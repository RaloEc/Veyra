# Guía Técnica e Implementación de Polar.sh en Veyra

## 1. Arquitectura Final

Polar.sh actúa como procesador de pagos y *Merchant of Record* (MoR). Supabase es la única fuente de verdad para determinar el tier (`free` | `pro`) y los límites de cada usuario mediante `public.subscriptions`, `public.plan_limits`, `get_effective_user_tier()` y `get_entitlements()`.

```mermaid
flowchart LR
  Client["Veyra Web / Android APK"] -->|"JWT Supabase"| CheckoutFn["Edge Function: polar-checkout"]
  CheckoutFn -->|"externalCustomerId = auth.uid()"| PolarAPI["Polar API (Sandbox / Prod)"]
  PolarAPI -->|"checkout_url"| Client
  Client -->|"Pago alojado"| PolarHosted["Polar Checkout"]
  PolarHosted -->|"Redirect success_url / veyra://billing/return"| Client
  PolarAPI -->|"Standard Webhooks (HMAC)"| WebhookFn["Edge Function: polar-webhook"]
  WebhookFn -->|"Idempotencia + Estado"| DB["PostgreSQL (subscriptions, polar_webhook_events)"]
  DB -->|"Trigger trg_sync_profile_is_premium"| Profiles["profiles.is_premium"]
  DB -->|"Realtime + RPC get_entitlements()"| Client
  Client -->|"Caché offline 7d"| LocalCache["AsyncStorage + SQLite sync_metadata"]
```

---

## 2. Esquema de Base de Datos y Migración

Archivo de migración: `supabase/migrations/20261210_polar_billing_schema.sql` (aplicada en Supabase como `polar_billing_schema`).

### Cambios sobre `public.subscriptions` (reutilizando la tabla existente)
- Columnas agregadas:
  - `polar_customer_id text`
  - `polar_product_id text`
  - `current_period_start timestamptz`
  - `last_event_at timestamptz`
- `status CHECK` ampliado: `'active'`, `'trialing'`, `'past_due'`, `'canceled'`, `'expired'`, `'revoked'`, `'incomplete'`, `'incomplete_expired'`, `'unpaid'`.

### Nueva tabla `public.polar_webhook_events`
- Columnas: `id`, `webhook_id` (`UNIQUE`), `event_type`, `event_timestamp`, `polar_subscription_id`, `polar_customer_id`, `user_id`, `processing_status` (`'processing' | 'processed' | 'ignored' | 'failed'`), `error_message`, `payload`, `received_at`, `processed_at`.
- RLS: Habilitada y acceso revocado para `PUBLIC`, `anon` y `authenticated` (exclusiva de `service_role`).

### Seguridad añadida
- Trigger `trg_protect_profile_is_premium` (`BEFORE INSERT OR UPDATE` en `public.profiles`): impide que `authenticated` o `anon` modifiquen `is_premium` directamente desde el cliente.
- `get_effective_user_tier(p_user_id)`: exige `grace_period_ends_at > now()` explícito para `past_due` y revoca acceso en `revoked`, `incomplete`, `incomplete_expired`, `unpaid` y `expired`.

---

## 3. Reglas de Estados y Permisos

| Estado en Polar | Acceso en Veyra | Regla aplicada |
| :--- | :--- | :--- |
| `active` | `pro` | Mientras `current_period_end > now()` (o `NULL`). Si `cancel_at_period_end = true`, conserva acceso hasta `current_period_end`. |
| `trialing` | `pro` | Mientras `trial_ends_at > now()` (o `NULL`). |
| `past_due` | `pro` (temporal) | Gracia de **3 días** (`grace_period_ends_at`) desde el primer fallo de cobro. Si se recupera (`subscription.active`), vuelve a `active`. |
| `canceled` | `pro` hasta fin de periodo / `free` al vencer | Mantiene acceso si `current_period_end > now()`; al vencer pasa a `free`. |
| `revoked` | `free` (inmediato) | Retira permisos inmediatamente. |
| `incomplete` / `incomplete_expired` / `unpaid` / `expired` | `free` | Sin acceso Pro. |
| `order.refunded` | Según estado oficial | `polar-webhook` consulta `polar.subscriptions.get()` en Polar para aplicar el estado oficial resultante. |

---

## 4. Edge Functions Implementadas

- `supabase/functions/_shared/polar.ts`: Configuración por entorno (`sandbox` | `production`), validación de allowlist de URLs de retorno, mapeo de estados y protección contra eventos desordenados.
- `supabase/functions/polar-checkout/index.ts` (`verify_jwt = true`): Valida JWT, valida `plan` (`monthly` | `yearly`), evita compras duplicadas (`409 ALREADY_SUBSCRIBED`) y crea checkout con `externalCustomerId = user.id`.
- `supabase/functions/polar-webhook/index.ts` (`verify_jwt = false` en `supabase/config.toml`): Verifica firma Standard Webhooks sobre el cuerpo raw (`req.text()`), garantiza idempotencia vía `polar_webhook_events` y sincroniza `public.subscriptions`.
- `supabase/functions/polar-portal/index.ts` (`verify_jwt = true`): Verifica JWT y crea sesión de Customer Portal en Polar.

---

## 5. Variables de Entorno Necesarias

Plantilla sin secretos en `supabase/.env.polar.example`:
- `POLAR_ENVIRONMENT`: `sandbox` o `production`
- `POLAR_ACCESS_TOKEN`: Organization Access Token de Polar
- `POLAR_WEBHOOK_SECRET`: Secreto del endpoint webhook en Polar
- `POLAR_PRODUCT_ID_PRO_MONTHLY`: ID del producto mensual en Polar
- `POLAR_PRODUCT_ID_PRO_YEARLY`: ID del producto anual en Polar
- `POLAR_DEFAULT_RETURN_URL`: URL web por defecto tras checkout/portal
- `POLAR_ALLOWED_RETURN_URLS`: Prefijos permitidos (incluye `veyra://billing/return` y dominio web)

En Android (`EXPO_PUBLIC_DISTRIBUTION_CHANNEL`):
- `apk` (por defecto): habilita checkout externo vía Polar.
- `play_store`: oculta botones de compra externos hasta integrar Google Play Billing.

---

## 6. Configuración Paso a Paso en Polar (Sandbox y Producción)

### 6.1. Crear Organización y Productos
1. Crear cuenta/organización en **Sandbox** (`https://sandbox.polar.sh`) para pruebas y luego en **Producción** (`https://polar.sh`).
2. En **Products → Create Product**, crear dos productos recurrentes:
   - **Veyra Pro Monthly** (facturación mensual).
   - **Veyra Pro Yearly** (facturación anual).
   - Copiar ambos Product IDs a `POLAR_PRODUCT_ID_PRO_MONTHLY` y `POLAR_PRODUCT_ID_PRO_YEARLY`.
3. No activar precios definitivos sin verificar en producción; los IDs son 100% configurables vía secretos en Supabase.

### 6.2. Configurar Webhook
1. En **Settings → Webhooks → Add Endpoint**:
   - URL: `https://rrwoompvuggcczggfgiq.supabase.co/functions/v1/polar-webhook`
   - Eventos mínimos recomendados:
     - `subscription.created`
     - `subscription.updated`
     - `subscription.active`
     - `subscription.canceled`
     - `subscription.revoked`
     - `order.paid`
     - `order.refunded`
2. Copiar el *Webhook Secret* a `POLAR_WEBHOOK_SECRET`.

### 6.3. Customer Portal y Credenciales
1. En **Settings → Developers → Organization Access Tokens**, crear un token con permisos de lectura/escritura en checkouts, customer sessions y subscriptions (`POLAR_ACCESS_TOKEN`).
2. Configurar los secretos y desplegar las 3 Edge Functions vía CLI:
   ```bash
   supabase secrets set --env-file supabase/.env.polar.local --project-ref rrwoompvuggcczggfgiq
   supabase functions deploy polar-checkout --project-ref rrwoompvuggcczggfgiq
   supabase functions deploy polar-webhook --project-ref rrwoompvuggcczggfgiq
   supabase functions deploy polar-portal --project-ref rrwoompvuggcczggfgiq
   ```

### 6.4. Desembolsos desde Ecuador (Stripe Connect Express)
1. En **Settings → Payouts**, conectar una cuenta **Stripe Connect Express** seleccionando **Ecuador (`EC`)**.
2. Completar verificación de identidad/negocio (nombre legal o razón social exacta al titular de la cuenta bancaria, dirección física en Ecuador, documento/RUC).
3. Registrar una cuenta bancaria ecuatoriana en **USD** compatible con transferencias internacionales **SWIFT / Wire** (código SWIFT/BIC de 8 u 11 caracteres + número de cuenta).
4. Los retiros se solicitan manualmente desde el dashboard de Polar cuando el saldo supere el mínimo configurado y tardan de 1 a 7 días hábiles vía SWIFT.

---

## 7. Paso de Sandbox a Producción

1. Crear los productos Monthly y Yearly en `https://polar.sh` (producción).
2. Crear el endpoint de webhook de producción apuntando a `https://rrwoompvuggcczggfgiq.supabase.co/functions/v1/polar-webhook`.
3. Generar el `POLAR_ACCESS_TOKEN` de producción.
4. Actualizar secretos en Supabase con `POLAR_ENVIRONMENT=production` y los nuevos tokens/IDs.
5. Realizar una compra real de verificación y confirmar fila en `public.subscriptions` y `public.polar_webhook_events`.

---

## 8. Procedimiento de Recuperación ante Fallos de Webhooks

1. Consultar eventos fallidos o ignorados en Supabase:
   ```sql
   SELECT webhook_id, event_type, polar_subscription_id, user_id, processing_status, error_message, received_at
   FROM public.polar_webhook_events
   WHERE processing_status = 'failed'
   ORDER BY received_at DESC;
   ```
2. Corregir la causa raíz (por ejemplo, secreto o variable faltante).
3. Reenviar el evento desde el dashboard de Polar (*Settings → Webhooks → Deliveries → Redeliver*). Como `polar-webhook` permite reintentar eventos previamente marcados como `failed`, el procesamiento se ejecutará de forma idempotente.

---

## 9. Archivos Creados y Modificados

### Backend (`D:\Programas\Veyra\supabase\`)
- `migrations/20261210_polar_billing_schema.sql`
- `functions/_shared/polar.ts`
- `functions/_shared/__tests__/polar.test.mjs`
- `functions/polar-checkout/index.ts`
- `functions/polar-webhook/index.ts`
- `functions/polar-portal/index.ts`
- `config.toml`
- `.env.polar.example`

### Veyra Web (`D:\Programas\Veyra WEB\`)
- `src/lib/polarBilling.ts`
- `src/modules/billing/BillingReturnPage.tsx`
- `src/components/common/UpgradePromptModal.tsx`
- `src/components/common/PlanUsagePanel.tsx`
- `src/App.tsx`

### Veyra Android (`D:\Programas\Veyra\`)
- `src/services/polarBillingService.ts`
- `src/store/useSubscriptionStore.ts`
- `src/components/subscription/PlanUsageSection.tsx`
- `app/upgrade.tsx`
- `app/_layout.tsx`
- `test/polarOffline.test.mjs`
- `docs/POLAR_BILLING_GUIDE.md`

---

## 10. Resultados de Pruebas y Limitaciones Conocidas

- **Pruebas unitarias ejecutadas (`node --test`)**: 8/8 aprobadas (`polar.test.mjs` + `polarOffline.test.mjs`).
- **TypeScript (`npx tsc --noEmit`)**: Verificado en `Veyra WEB` (exit 0) y `Veyra` Android.
- **Limitaciones conocidas**:
  - `deno` y `supabase` CLI no están instalados en esta máquina, por lo que las 3 Edge Functions nuevas (`polar-checkout`, `polar-webhook`, `polar-portal`) quedaron listas en el repositorio pero **pendientes de despliegue con `supabase functions deploy`** y configuración de secretos Sandbox reales en Polar.
  - Las pruebas end-to-end contra Polar Sandbox (pago exitoso, rechazado, abandono, webhook real con firma HMAC, APK físico) requieren desplegar las funciones y configurar los secretos de Sandbox en Supabase.
