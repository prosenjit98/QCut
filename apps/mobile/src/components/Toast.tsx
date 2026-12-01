import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, SHADOW, TONE } from '@/lib/theme';
import { Icon, T, useReducedMotion, type IconName } from './ui';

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
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  // Each new toast drops in from above with a little spring, and slides away when it times out.
  useEffect(() => {
    if (!msg) return;
    if (reduced) {
      v.setValue(1);
      return;
    }
    v.setValue(0);
    Animated.spring(v, { toValue: 1, friction: 7, tension: 90, useNativeDriver: true }).start();
  }, [msg, reduced, v]);
  useEffect(() => {
    const l = (m: ToastMsg) => setMsg(m);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  useEffect(() => {
    if (!msg) return;
    const clear = () => setMsg((x) => (x?.id === msg.id ? null : x));
    const id = setTimeout(() => {
      if (reduced) return clear();
      Animated.timing(v, { toValue: 0, duration: 220, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(clear);
    }, 5000);
    return () => clearTimeout(id);
  }, [msg, reduced, v]);
  if (!msg) return null;
  const c = TONE[msg.tone];
  return (
    <Animated.View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 12,
        right: 12,
        top: insets.top + 8,
        opacity: v,
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-40, 0] }) }, { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }],
      }}
    >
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
    </Animated.View>
  );
}
