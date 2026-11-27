// ═══════════════════════════════════════════════════════════════
// FINCALIX — FINANCIAL HEALTH SCORE GAUGE (SVG Arc)
// ═══════════════════════════════════════════════════════════════

import { motion } from 'framer-motion';
import type { FinancialHealthScore } from '../../utils/expenseCalculations';
import { useAppColors } from '../../theme/useAppColors';

interface Props {
  score: FinancialHealthScore;
  size?: number;
  textColor?: string;
  mutedColor?: string;
  bgColor?: string;
}

// One colour per grade for the arc, the score and the "Grade B" chip, as a palette class: the theme
// sheet gives it a shade that can be read on that theme (bright yellow or lime cannot be read on a
// white card). The arc is drawn in the same colour (currentColor); the chip is a tint of it.
const GRADE_TEXT: Record<string, { text: string; chip: string }> = {
  'A+': { text: 'text-green-600', chip: 'bg-green-500/10' },
  'A': { text: 'text-green-500', chip: 'bg-green-500/10' },
  'B+': { text: 'text-lime-500', chip: 'bg-lime-500/10' },
  'B': { text: 'text-yellow-500', chip: 'bg-yellow-500/10' },
  'C': { text: 'text-amber-500', chip: 'bg-amber-500/10' },
  'D': { text: 'text-red-500', chip: 'bg-red-500/10' },
  'F': { text: 'text-red-600', chip: 'bg-red-500/10' },
};

export default function HealthScoreGauge({
  score,
  size = 180,
  mutedColor,
  bgColor,
}: Props) {
  const c = useAppColors();
  const muted = mutedColor ?? c.textMuted;
  const track = bgColor ?? c.border;
  const cx = size / 2;
  const cy = size / 2 + 10;
  const radius = size / 2 - 16;
  const strokeWidth = 14;

  // Arc from -210° to +30° (240° sweep, bottom-centered gap)
  const startAngle = -210;
  const endAngle = 30;
  const totalSweep = endAngle - startAngle; // 240°
  const scoreAngle = startAngle + (score.overall / 100) * totalSweep;
  const gradeText = GRADE_TEXT[score.grade] || { text: 'text-muted-foreground', chip: 'bg-muted' };

  const polarToCartesian = (angle: number) => {
    const rad = (angle * Math.PI) / 180;
    return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) };
  };

  const describeArc = (startA: number, endA: number) => {
    const start = polarToCartesian(startA);
    const end = polarToCartesian(endA);
    const sweep = endA - startA;
    const largeArc = sweep > 180 ? 1 : 0;
    return `M ${start.x} ${start.y} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x} ${end.y}`;
  };

  // Calculate stroke-dasharray for animated fill
  const circumference = 2 * Math.PI * radius;
  const arcLength = (totalSweep / 360) * circumference;
  const filledLength = (score.overall / 100) * arcLength;

  return (
    <div className="relative flex flex-col items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {/* Background arc */}
        <path
          d={describeArc(startAngle, endAngle)}
          fill="none"
          stroke={track}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />
        {/* Score arc */}
        <motion.path
          d={describeArc(startAngle, endAngle)}
          fill="none"
          className={gradeText.text}
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={`${arcLength}`}
          strokeDashoffset={arcLength - filledLength}
          initial={{ strokeDashoffset: arcLength }}
          animate={{ strokeDashoffset: arcLength - filledLength }}
          transition={{ duration: 1.2, ease: 'easeOut' }}
        />
        {/* Tick marks */}
        {[0, 25, 50, 75, 100].map(tick => {
          const tickAngle = startAngle + (tick / 100) * totalSweep;
          const outer = polarToCartesian(tickAngle);
          const inner = {
            x: cx + (radius - strokeWidth / 2 - 4) * Math.cos((tickAngle * Math.PI) / 180),
            y: cy + (radius - strokeWidth / 2 - 4) * Math.sin((tickAngle * Math.PI) / 180),
          };
          return (
            <line key={tick} x1={outer.x} y1={outer.y} x2={inner.x} y2={inner.y}
              stroke={muted} strokeWidth={1.5} opacity={0.3} />
          );
        })}
      </svg>

      {/* Center content */}
      <div className="absolute inset-0 flex flex-col items-center justify-center" style={{ paddingTop: 12 }}>
        <motion.span
          className={`text-3xl font-black leading-none ${gradeText.text}`}
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.3 }}
        >
          {score.overall}
        </motion.span>
        <span className="text-[10px] font-bold mt-0.5" style={{ color: muted }}>/ 100</span>
        <motion.span
          className={`text-xs font-black mt-1 px-3 py-0.5 rounded-full ${gradeText.chip} ${gradeText.text}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.6 }}
        >
          Grade {score.grade}
        </motion.span>
      </div>
    </div>
  );
}
