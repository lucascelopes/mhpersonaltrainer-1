import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  AppState,
  Platform,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  Vibration,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import { spacing, borderRadius } from '../../theme';

interface WorkoutTimerProps {
  initialSeconds?: number;
  onComplete?: () => void;
  onTimeUpdate?: (seconds: number) => void;
  autoStart?: boolean;
  showControls?: boolean;
  mode?: 'countdown' | 'stopwatch';
  size?: 'small' | 'medium' | 'large';
}

export function WorkoutTimer({
  initialSeconds = 60,
  onComplete,
  onTimeUpdate,
  autoStart = false,
  showControls = true,
  mode = 'countdown',
  size = 'medium',
}: WorkoutTimerProps) {
  const { colors } = useTheme();
  const countdown = mode === 'countdown';
  const initialMs = countdown && Number.isFinite(initialSeconds) ? Math.max(0, initialSeconds * 1000) : 0;
  const initialDisplay = Math.ceil(initialMs / 1000);
  const [seconds, setSeconds] = useState(initialDisplay);
  const [phase, setPhase] = useState<'idle' | 'running' | 'paused'>('idle');
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const clock = useRef<{ valueMs: number; startedAt: number | null }>({ valueMs: initialMs, startedAt: null });
  const shownSeconds = useRef(initialDisplay);
  const onCompleteRef = useRef(onComplete);
  const onTimeUpdateRef = useRef(onTimeUpdate);

  const formatTime = (totalSeconds: number): string => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  useEffect(() => {
    onCompleteRef.current = onComplete;
    onTimeUpdateRef.current = onTimeUpdate;
  }, [onComplete, onTimeUpdate]);

  useEffect(() => {
    const startNow = autoStart && (!countdown || initialMs > 0);
    clock.current = { valueMs: initialMs, startedAt: startNow ? Date.now() : null };
    shownSeconds.current = initialDisplay;
    setSeconds(initialDisplay);
    setPhase(startNow ? 'running' : 'idle');
  }, [autoStart, countdown, initialDisplay, initialMs]);

  const readClock = useCallback(() => {
    const { startedAt, valueMs } = clock.current;
    if (startedAt === null) return valueMs;
    const elapsed = Math.max(0, Date.now() - startedAt);
    return countdown ? Math.max(0, valueMs - elapsed) : valueMs + elapsed;
  }, [countdown]);

  const showValue = useCallback((valueMs: number) => {
    const value = countdown ? Math.ceil(valueMs / 1000) : Math.floor(valueMs / 1000);
    if (shownSeconds.current === value) return;
    shownSeconds.current = value;
    setSeconds(value);
    onTimeUpdateRef.current?.(value);
  }, [countdown]);

  const tick = useCallback(() => {
    if (clock.current.startedAt === null) return null;
    const value = readClock();
    if (countdown && value === 0) {
      clock.current = { valueMs: 0, startedAt: null };
      setPhase('idle');
      showValue(0);
      if (Platform.OS !== 'web') Vibration.vibrate([0, 500, 200, 500]);
      onCompleteRef.current?.();
      return null;
    }
    showValue(value);
    return value;
  }, [countdown, readClock, showValue]);

  useEffect(() => {
    if (phase !== 'running') return;
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.1, duration: 500, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 500, useNativeDriver: true }),
      ])
    );
    pulse.start();
    const timer = setInterval(tick, 250);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
      pulse.stop();
      pulseAnim.setValue(1);
    };
  }, [phase, pulseAnim, tick]);

  const handleStart = () => {
    if (countdown && initialMs === 0) return;
    const value = phase === 'paused' ? clock.current.valueMs : initialMs;
    clock.current = { valueMs: value, startedAt: Date.now() };
    showValue(value);
    setPhase('running');
  };

  const handlePause = () => {
    const value = tick();
    if (value === null) return;
    clock.current = { valueMs: value, startedAt: null };
    setPhase('paused');
  };

  const handleReset = () => {
    clock.current = { valueMs: initialMs, startedAt: null };
    showValue(initialMs);
    setPhase('idle');
  };

  const getTimerSize = () => {
    switch (size) {
      case 'small':
        return { container: 80, text: 20 };
      case 'medium':
        return { container: 120, text: 32 };
      case 'large':
        return { container: 180, text: 48 };
      default:
        return { container: 120, text: 32 };
    }
  };

  const timerSize = getTimerSize();
  const isLowTime = mode === 'countdown' && seconds <= 10 && seconds > 0;

  return (
    <View style={styles.container}>
      <Animated.View
        style={[
          styles.timerContainer,
          {
            width: timerSize.container,
            height: timerSize.container,
            backgroundColor: isLowTime ? colors.error + '20' : colors.surface,
            borderColor: phase === 'running'
              ? (isLowTime ? colors.error : colors.primary)
              : colors.border,
            transform: [{ scale: pulseAnim }],
          },
        ]}
      >
        <Text
          style={[
            styles.timerText,
            {
              fontSize: timerSize.text,
              color: isLowTime ? colors.error : colors.text,
            },
          ]}
        >
          {formatTime(seconds)}
        </Text>
        <Text style={[styles.modeLabel, { color: colors.textMuted }]}>
          {mode === 'countdown' ? 'Descanso' : 'Tempo'}
        </Text>
      </Animated.View>

      {showControls && (
        <View style={styles.controls}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={phase === 'running' ? 'Pausar cronômetro' : phase === 'paused' ? 'Retomar cronômetro' : 'Iniciar cronômetro'}
            style={[styles.controlButton, { backgroundColor: phase === 'running' ? colors.warning : colors.primary }]}
            onPress={phase === 'running' ? handlePause : handleStart}
          >
            <Ionicons name={phase === 'running' ? 'pause' : 'play'} size={24} color="#fff" />
          </TouchableOpacity>

          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Reiniciar cronômetro"
            style={[styles.controlButton, { backgroundColor: colors.surface }]}
            onPress={handleReset}
          >
            <Ionicons name="refresh" size={24} color={colors.text} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
  },
  timerContainer: {
    borderRadius: borderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
  },
  timerText: {
    fontWeight: 'bold',
    fontVariant: ['tabular-nums'],
  },
  modeLabel: {
    fontSize: 12,
    marginTop: spacing.xs,
  },
  controls: {
    flexDirection: 'row',
    marginTop: spacing.lg,
    gap: spacing.md,
  },
  controlButton: {
    width: 48,
    height: 48,
    borderRadius: borderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
