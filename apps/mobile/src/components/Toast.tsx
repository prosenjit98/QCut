import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, SHADOW, TONE } from '@/lib/theme';
import { Icon, T, type IconName } from './ui';

/** Small global toast (in-app notices, socket `notice` events, foreground pushes). */
type ToastMsg = { id: number; text: string; tone: 'info' | 'ok' | 'warn' | 'bad'; icon?: IconName };
let seq = 0;
const listeners = new Set<(m: ToastMsg) => void>();

export function toast(text: string, tone: ToastMsg['tone'] = 'info', icon?: IconName) {
  const m = { id: ++seq, text, tone, icon };
  for (const l of listeners) l(m);
}

export function ToastHost() {
  const insets = useSafeAreaInsets();
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  useEffect(() => {
    const l = (m: ToastMsg) => setMsg(m);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  useEffect(() => {
    if (!msg) return;
    const id = setTimeout(() => setMsg((x) => (x?.id === msg.id ? null : x)), 5000);
    return () => clearTimeout(id);
  }, [msg]);
  if (!msg) return null;
  const c = TONE[msg.tone];
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 12, right: 12, top: insets.top + 8 }}>
      <Pressable
        onPress={() => setMsg(null)}
        accessibilityRole="alert"
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 16, backgroundColor: c.bg, borderWidth: 1, borderColor: C.border, ...SHADOW.raised }}
      >
        <Icon name={msg.icon ?? 'notifications'} size={20} color={c.fg} />
        <T bold color={c.fg} style={{ flex: 1 }}>
          {msg.text}
        </T>
      </Pressable>
    </View>
  );
}
