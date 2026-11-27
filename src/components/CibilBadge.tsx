import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAppColors } from '../theme/useAppColors';
import { useCibil } from '../context/CibilContext';
import { getCibilTier, cibilFillColor, cibilTextColor } from '../data/cibilData';
import { cibilTierLabel } from '../utils/loanUi';

/** `loanType` is still accepted so every calculator can keep passing it; the badge shows the same thing on all of them. */
interface Props { loanType?: string }

/** The user's saved CIBIL score and its band. It never shows an interest rate or an approval verdict. */
export default function CibilBadge(_props: Props) {
    const { t } = useTranslation();
    const c = useAppColors();
    const navigate = useNavigate();
    const { profile, hasProfile, color } = useCibil();

    if (!hasProfile) {
        return (
            <button onClick={() => navigate('/cibil-profile')}
                className="w-full p-3 rounded-2xl border flex items-center gap-3 mb-3"
                style={{ backgroundColor: c.card, borderColor: c.border }}
            >
                <span className="text-xl">📊</span>
                <div className="flex-1 min-w-0 text-left">
                    <p className="text-xs font-bold" style={{ color: c.text }}>{t('cibil.addScoreTitle')}</p>
                    <p className="text-[9px]" style={{ color: c.textSecondary }}>{t('cibil.addScoreDesc', 'Save it once and see it on every loan screen')}</p>
                </div>
                <span className="text-[10px] font-bold px-2 py-1 rounded-lg bg-violet-600 text-white shrink-0">{t('cibil.add')}</span>
            </button>
        );
    }

    const score = profile?.score ?? null;
    const isNTC = profile?.isNTC ?? false;
    const tierData = getCibilTier(isNTC ? 0 : (score || 0));

    return (
        <button onClick={() => navigate('/cibil-profile')}
            className="w-full p-3 rounded-2xl border flex items-center gap-3 mb-3"
            style={{ backgroundColor: `${color}08`, borderColor: `${color}30` }}
        >
            <div className="w-10 h-10 rounded-xl flex items-center justify-center text-sm font-black text-white shrink-0" style={{ backgroundColor: cibilFillColor(color) }}>
                {isNTC ? 'NH' : score}
            </div>
            <div className="flex-1 min-w-0 text-left">
                <p className="text-xs font-bold" style={{ color: cibilTextColor(color, c.isDark) }}>{tierData.emoji} {cibilTierLabel(tierData)}</p>
                <p className="text-[9px]" style={{ color: c.textSecondary }}>{t(tierData.description)}</p>
            </div>
            <span className="text-[9px] font-medium shrink-0" style={{ color: c.textSecondary }}>{t('cibil.update')}</span>
        </button>
    );
}
