import * as WebBrowser from 'expo-web-browser';
import { Linking } from 'react-native';
import { supabase } from '../lib/supabase';
import { useSubscriptionStore } from '../store/useSubscriptionStore';

export type PolarPlanInterval = 'monthly' | 'yearly';

const BILLING_RETURN_URL = 'veyra://billing/return';

/**
 * Permite ocultar botones de compra externos en una futura compilación
 * destinada a Google Play hasta que se integre Google Play Billing.
 */
export function isExternalPolarCheckoutAllowed(): boolean {
  const channel = (process.env.EXPO_PUBLIC_DISTRIBUTION_CHANNEL ?? 'apk').trim().toLowerCase();
  return channel !== 'play_store';
}

async function extractInvokeError(error: unknown, fallback: string): Promise<string> {
  if (error && typeof error === 'object') {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const body = await ctx.clone().json();
        if (body?.error && typeof body.error === 'string') {
          return body.error;
        }
      } catch {
        // ignore
      }
    }
    const msg = (error as { message?: string }).message;
    if (msg) return msg;
  }
  return fallback;
}

async function openExternalBillingUrl(url: string): Promise<void> {
  try {
    await WebBrowser.openAuthSessionAsync(url, BILLING_RETURN_URL);
  } catch {
    await Linking.openURL(url);
  }
}

export const PolarBillingService = {
  async startCheckout(plan: PolarPlanInterval): Promise<void> {
    if (!isExternalPolarCheckoutAllowed()) {
      throw new Error('Las compras externas no están habilitadas en este canal de distribución.');
    }

    const { data, error } = await supabase.functions.invoke<{
      checkout_url: string;
      checkout_id: string;
    }>('polar-checkout', {
      body: {
        plan,
        success_url: `${BILLING_RETURN_URL}?status=success&checkout_id={CHECKOUT_ID}`,
        return_url: BILLING_RETURN_URL,
      },
    });

    if (error || !data?.checkout_url) {
      const msg = await extractInvokeError(
        error,
        'No se pudo iniciar el proceso de pago. Intenta nuevamente.'
      );
      throw new Error(msg);
    }

    await openExternalBillingUrl(data.checkout_url);
    await useSubscriptionStore.getState().refresh();
  },

  async openCustomerPortal(): Promise<void> {
    const { data, error } = await supabase.functions.invoke<{
      portal_url: string;
    }>('polar-portal', {
      body: {
        return_url: BILLING_RETURN_URL,
      },
    });

    if (error || !data?.portal_url) {
      const msg = await extractInvokeError(
        error,
        'No se pudo abrir el portal de administración de suscripción.'
      );
      throw new Error(msg);
    }

    await openExternalBillingUrl(data.portal_url);
    await useSubscriptionStore.getState().refresh();
  },
};
