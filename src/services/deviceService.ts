import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { supabase } from '../lib/supabase';

export interface ConnectedDevice {
    id: string;
    type: 'mobile_android' | 'mobile_ios' | 'web_browser' | 'desktop_pwa';
    name: string;
    model?: string;
    rawDeviceId?: string;
    token?: string;
    endpoint?: string;
    os: string;
    browser?: string;
    isPwa?: boolean;
    location?: string;
    isCurrent: boolean;
    lastActive: string;
    createdAt?: string;
    source: 'push_tokens' | 'web_push' | 'current';
}

function parseUserAgent(ua: string): { browser: string; os: string; isMobile: boolean } {
    let browser = 'Navegador Web';
    let os = 'Desconocido';
    const isMobile = /Android|iPhone|iPad|iPod/i.test(ua);

    if (/Windows NT 10.0/i.test(ua)) os = 'Windows 10/11';
    else if (/Windows/i.test(ua)) os = 'Windows';
    else if (/Mac OS X/i.test(ua)) os = 'macOS';
    else if (/Android/i.test(ua)) os = 'Android';
    else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
    else if (/Linux/i.test(ua)) os = 'Linux';

    if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
    else if (/Chrome\//i.test(ua)) browser = 'Google Chrome';
    else if (/Firefox\//i.test(ua)) browser = 'Mozilla Firefox';
    else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = 'Apple Safari';
    else if (/Opera|OPR\//i.test(ua)) browser = 'Opera';

    return { browser, os, isMobile };
}

export class DeviceService {
    public static getCurrentDeviceInfo(): ConnectedDevice {
        const isAndroid = Platform.OS === 'android';
        const isIos = Platform.OS === 'ios';
        const realModel =
            [Device.brand, Device.modelName].filter(Boolean).join(' ') ||
            Device.deviceName ||
            undefined;

        return {
            id: 'current-session',
            rawDeviceId: Constants.installationId || undefined,
            type: isAndroid ? 'mobile_android' : isIos ? 'mobile_ios' : 'web_browser',
            name:
                realModel ||
                (isAndroid
                    ? 'Este dispositivo Android'
                    : isIos
                        ? 'Este iPhone / iPad'
                        : 'Este navegador'),
            model: realModel,
            os: isAndroid ? 'Google Android' : isIos ? 'Apple iOS' : 'Web',
            isCurrent: true,
            lastActive: new Date().toISOString(),
            source: 'current',
        };
    }

    /**
     * Carga los dispositivos registrados en Supabase:
     * 1. `push_tokens` (Teléfonos Android y iPhones registrados con la app móvil)
     * 2. `web_push_subscriptions` (Navegadores o PWAs con notificaciones web)
     */
    public static async fetchConnectedDevices(userId: string): Promise<ConnectedDevice[]> {
        const currentDevice = this.getCurrentDeviceInfo();
        if (!userId) return [currentDevice];

        const devices: ConnectedDevice[] = [currentDevice];
        const currentInstallationId = Constants.installationId || undefined;

        try {
            const { data: pushTokens, error: pushErr } = await supabase
                .from('push_tokens')
                .select('*')
                .eq('user_id', userId)
                .order('updated_at', { ascending: false });

            if (!pushErr && pushTokens && pushTokens.length > 0) {
                const seenDeviceIds = new Set<string>();

                for (const item of pushTokens) {
                    if (item.device_id) {
                        if (seenDeviceIds.has(item.device_id)) continue;
                        seenDeviceIds.add(item.device_id);
                    }

                    // Evitar duplicar el dispositivo actual
                    if (currentInstallationId && item.device_id === currentInstallationId) {
                        if (item.location) currentDevice.location = item.location;
                        if (item.device_model) {
                            currentDevice.name = item.device_model;
                            currentDevice.model = item.device_model;
                        }
                        if (item.created_at) currentDevice.createdAt = item.created_at;
                        if (item.updated_at) currentDevice.lastActive = item.updated_at;
                        continue;
                    }

                    const isAndroid = item.platform === 'android';
                    const isIos = item.platform === 'ios';
                    const fallbackName = isIos
                        ? 'iPhone / iPad'
                        : isAndroid
                            ? 'Dispositivo Android'
                            : 'Dispositivo Móvil';

                    devices.push({
                        id: item.id || `push-${String(item.token || '').slice(-8)}`,
                        token: item.token,
                        rawDeviceId: item.device_id || undefined,
                        type: isIos ? 'mobile_ios' : isAndroid ? 'mobile_android' : 'web_browser',
                        name: item.device_model || fallbackName,
                        model: item.device_model || undefined,
                        os: isIos ? 'Apple iOS' : isAndroid ? 'Google Android' : 'Móvil',
                        location: item.location || undefined,
                        isCurrent: false,
                        lastActive: item.updated_at || item.created_at || new Date().toISOString(),
                        createdAt: item.created_at || undefined,
                        source: 'push_tokens',
                    });
                }
            }

            const { data: webSubs, error: webErr } = await supabase
                .from('web_push_subscriptions')
                .select('*')
                .eq('user_id', userId)
                .order('last_seen_at', { ascending: false });

            if (!webErr && webSubs && webSubs.length > 0) {
                for (const sub of webSubs) {
                    const parsed = parseUserAgent(sub.user_agent || '');
                    const isPwa = Boolean(sub.is_pwa);
                    devices.push({
                        id: sub.id || `web-${String(sub.endpoint || '').slice(-8)}`,
                        endpoint: sub.endpoint,
                        type: isPwa ? 'desktop_pwa' : parsed.isMobile ? 'mobile_android' : 'web_browser',
                        name: isPwa
                            ? `${parsed.browser} (App PWA)`
                            : `${parsed.browser} en ${parsed.os}`,
                        os: parsed.os,
                        browser: parsed.browser,
                        isPwa,
                        location: sub.location || undefined,
                        isCurrent: false,
                        lastActive: sub.last_seen_at || sub.created_at || new Date().toISOString(),
                        createdAt: sub.created_at || undefined,
                        source: 'web_push',
                    });
                }
            }
        } catch (e) {
            console.warn('[DeviceService] Error fetching connected devices:', e);
        }

        return devices;
    }

    /**
     * Desvincula un dispositivo (elimina su token de Supabase)
     * y emite la orden WebSocket de cierre de sesión forzado en tiempo real.
     */
    public static async removeDevice(
        device: ConnectedDevice,
        userId?: string
    ): Promise<{ success: boolean; error?: string }> {
        try {
            if (device.source === 'push_tokens') {
                const { error } = await supabase.from('push_tokens').delete().eq('id', device.id);
                if (error) return { success: false, error: error.message };
            } else if (device.source === 'web_push') {
                const { error } = await supabase.from('web_push_subscriptions').delete().eq('id', device.id);
                if (error) return { success: false, error: error.message };
            }

            if (userId) {
                supabase
                    .channel(`collab_sync_${userId}`, { config: { private: true } })
                    .send({
                        type: 'broadcast',
                        event: 'FORCE_SIGNOUT_DEVICE',
                        payload: {
                            targetDeviceId: device.rawDeviceId || (device.source === 'web_push' ? undefined : '*'),
                            targetToken: device.token,
                            targetEndpoint: device.endpoint,
                            pushTokenId: device.id,
                        },
                    })
                    .catch((err) =>
                        console.warn('[DeviceService] Error enviando broadcast de cierre forzado:', err)
                    );
            }

            return { success: true };
        } catch (e: unknown) {
            const msg = e instanceof Error ? e.message : 'Error desconocido';
            return { success: false, error: msg };
        }
    }
}
