import { registerPlugin, Capacitor, type PermissionState } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

export type AppNotificationPermission = NotificationPermission | 'prompt' | 'unsupported';

interface NotificationSettingsPlugin {
  openAppNotificationSettings(): Promise<void>;
}

const NotificationSettings = registerPlugin<NotificationSettingsPlugin>('NotificationSettings');

export const isAndroidApp = () => Capacitor.getPlatform() === 'android';
const isNativeApp = () => Capacitor.isNativePlatform();

function normalizeNativePermission(permission: PermissionState): AppNotificationPermission {
  if (permission === 'granted' || permission === 'denied') return permission;
  return 'prompt';
}

export async function getAppNotificationPermission(): Promise<AppNotificationPermission> {
  if (isNativeApp()) {
    try {
      const { display } = await LocalNotifications.checkPermissions();
      return normalizeNativePermission(display);
    } catch (error) {
      console.error('Could not check native notification permission.', error);
      return 'unsupported';
    }
  }
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission === 'default' ? 'prompt' : Notification.permission;
}

export async function requestAppNotificationPermission(): Promise<AppNotificationPermission> {
  if (isNativeApp()) {
    try {
      const current = await LocalNotifications.checkPermissions();
      if (current.display === 'prompt' || current.display === 'prompt-with-rationale') {
        const requested = await LocalNotifications.requestPermissions();
        return normalizeNativePermission(requested.display);
      }
      return normalizeNativePermission(current.display);
    } catch (error) {
      console.error('Could not request native notification permission.', error);
      return 'unsupported';
    }
  }
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'default') {
    return Notification.requestPermission();
  }
  return Notification.permission;
}

export async function openAppNotificationSettings(): Promise<void> {
  if (isAndroidApp()) await NotificationSettings.openAppNotificationSettings();
}

export async function showAppNotification(title: string, body: string, tag?: string): Promise<boolean> {
  if (isNativeApp()) {
    const { display } = await LocalNotifications.checkPermissions();
    if (display !== 'granted') return false;
    const id = Math.max(1, Date.now() % 2_147_483_647);
    await LocalNotifications.schedule({
      notifications: [{
        id,
        title,
        body,
        autoCancel: true,
        isExactNotification: false,
      }],
    });
    return true;
  }
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') return false;
  new Notification(title, { body, ...(tag ? { tag } : {}) });
  return true;
}

export async function scheduleStudyTimerNotification(deadline: number, mode: 'focus' | 'break'): Promise<number | null> {
  if (!isAndroidApp() || deadline <= Date.now()) return null;
  const { display } = await LocalNotifications.checkPermissions();
  if (display !== 'granted') return null;
  const id = Math.max(1, Math.floor(deadline % 2_147_483_647));
  await LocalNotifications.schedule({ notifications: [{
    id,
    title: mode === 'focus' ? 'Focus session complete!' : 'Break complete!',
    body: mode === 'focus' ? 'Great work. Your break is starting now.' : 'Break finished. Ready for another focus session?',
    schedule: { at: new Date(deadline) },
    autoCancel: true,
    isExactNotification: false,
  }] });
  return id;
}

export async function cancelStudyTimerNotifications(ids: number[]): Promise<void> {
  if (!isAndroidApp() || ids.length === 0) return;
  await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) });
}
