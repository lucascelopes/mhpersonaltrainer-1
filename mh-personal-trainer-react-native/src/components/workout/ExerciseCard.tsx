import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../hooks/useTheme';
import { spacing, borderRadius } from '../../theme';
import { WorkoutExercise } from '../../types/workout';
import { formatMetricText, formatMetricWithSuffix } from '../../utils/workoutMetrics';

interface ExerciseCardProps {
  exercise: WorkoutExercise;
  index: number;
  onPress?: () => void;
  onLongPress?: () => void;
  delayLongPress?: number;
  showDragHandle?: boolean;
  onDragHandlePressIn?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onVideoPress?: () => void;
  showActions?: boolean;
  isCompleted?: boolean;
  isSkipped?: boolean;
  isActive?: boolean;
  hideAdditionalInfo?: boolean;
}

export function ExerciseCard({
  exercise,
  index,
  onPress,
  onLongPress,
  delayLongPress,
  showDragHandle = false,
  onDragHandlePressIn,
  onEdit,
  onDelete,
  onVideoPress,
  showActions = false,
  isCompleted = false,
  isSkipped = false,
  isActive = false,
  hideAdditionalInfo = false,
}: ExerciseCardProps) {
  const { colors } = useTheme();
  const seriesLabel = formatMetricText(exercise.series);
  const repsLabel = formatMetricText(exercise.repeticoes);
  const cargaLabel = formatMetricWithSuffix(exercise.carga, ' kg');
  const intervaloLabel = formatMetricWithSuffix(exercise.intervalo, 's');

  return (
    <TouchableOpacity
      style={[
        styles.container,
        { 
          backgroundColor: colors.card,
          borderColor: isActive ? colors.primary : 'transparent',
          borderWidth: isActive ? 2 : 0,
        },
        isCompleted && styles.completedContainer,
        isSkipped && styles.skippedContainer,
      ]}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={delayLongPress}
      disabled={!onPress && !onLongPress}
      activeOpacity={onPress || onLongPress ? 0.7 : 1}
    >
      <View style={styles.content}>
        {showDragHandle && (
          <TouchableOpacity
            style={[styles.dragHandle, { backgroundColor: colors.surface }]}
            onPressIn={onDragHandlePressIn}
            disabled={!onDragHandlePressIn}
          >
            <Ionicons name="reorder-three-outline" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        )}
        <View
          style={[
            styles.indexBadge,
            { 
              backgroundColor: isCompleted 
                ? colors.success + '20' 
                : isActive 
                  ? colors.primary + '20' 
                  : colors.surface,
            },
          ]}
        >
          {isCompleted ? (
            <Ionicons name="checkmark" size={18} color={colors.success} />
          ) : (
            <Text
              style={[
                styles.indexText,
                { color: isActive ? colors.primary : colors.textSecondary },
              ]}
            >
              {index + 1}
            </Text>
          )}
        </View>

        <View style={styles.info}>
          <Text
            style={[
              styles.name,
              { color: colors.text },
              isCompleted && styles.completedText,
            ]}
            numberOfLines={1}
          >
            {exercise.nome}
          </Text>
          <View style={styles.details}>
            <View style={styles.detailItem}>
              <Ionicons name="repeat-outline" size={14} color={colors.textMuted} />
              <Text style={[styles.detailText, { color: colors.textMuted }]}>
                {seriesLabel}
                {seriesLabel && repsLabel ? ' x ' : ''}
                {repsLabel}
              </Text>
            </View>
            {!hideAdditionalInfo && cargaLabel && (
              <View style={styles.detailItem}>
                <Ionicons name="barbell-outline" size={14} color={colors.textMuted} />
                <Text style={[styles.detailText, { color: colors.textMuted }]}>
                  {cargaLabel}
                </Text>
              </View>
            )}
            {!hideAdditionalInfo && intervaloLabel && (
              <View style={styles.detailItem}>
                <Ionicons name="time-outline" size={14} color={colors.textMuted} />
                <Text style={[styles.detailText, { color: colors.textMuted }]}>
                  {intervaloLabel}
                </Text>
              </View>
            )}
          </View>
          {!hideAdditionalInfo && exercise.observacao && (
            <Text
              style={[styles.observation, { color: colors.textSecondary }]}
              numberOfLines={1}
            >
              {exercise.observacao}
            </Text>
          )}
        </View>

        {showActions && (
          <View style={styles.actions}>
            {onEdit && (
              <TouchableOpacity
                style={[styles.actionButton, { backgroundColor: colors.surface }]}
                onPress={onEdit}
              >
                <Ionicons name="pencil-outline" size={18} color={colors.primary} />
              </TouchableOpacity>
            )}
            {onDelete && (
              <TouchableOpacity
                style={[styles.actionButton, { backgroundColor: colors.error + '15' }]}
                onPress={onDelete}
              >
                <Ionicons name="trash-outline" size={18} color={colors.error} />
              </TouchableOpacity>
            )}
          </View>
        )}

        {!showActions && onPress && (
          <Ionicons
            name="chevron-forward"
            size={20}
            color={colors.textMuted}
          />
        )}
      </View>

      {!hideAdditionalInfo && exercise.videoUrl && (
        <TouchableOpacity
          style={[styles.videoIndicator, { backgroundColor: colors.primary + '15' }]}
          onPress={onVideoPress || onPress}
          disabled={!onVideoPress && !onPress}
        >
          <Ionicons name="play-circle-outline" size={14} color={colors.primary} />
          <Text style={[styles.videoText, { color: colors.primary }]}>Vídeo</Text>
        </TouchableOpacity>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: borderRadius.lg,
    marginBottom: spacing.md,
    overflow: 'hidden',
  },
  completedContainer: {
    opacity: 0.7,
  },
  skippedContainer: {
    opacity: 0.55,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.base,
  },
  indexBadge: {
    width: 36,
    height: 36,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  dragHandle: {
    width: 36,
    height: 36,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  indexText: {
    fontSize: 14,
    fontWeight: '600',
  },
  info: {
    flex: 1,
  },
  name: {
    fontSize: 15,
    fontWeight: '600',
    marginBottom: spacing.xs,
  },
  completedText: {
    textDecorationLine: 'line-through',
  },
  details: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  detailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  detailText: {
    fontSize: 12,
  },
  observation: {
    fontSize: 12,
    fontStyle: 'italic',
    marginTop: spacing.xs,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionButton: {
    width: 36,
    height: 36,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
  },
  videoText: {
    fontSize: 12,
    fontWeight: '500',
  },
});
