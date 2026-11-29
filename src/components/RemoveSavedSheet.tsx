import { AnimatePresence, motion } from 'framer-motion';
import { Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useBackClose } from '../utils/backStack';

/**
 * The question before a saved calculation is removed from a calculator screen (CLAUDE.md: a control that
 * deletes saved data asks first; Cancel keeps it). The same bottom sheet as the saved-loan delete in
 * LoanDetail.tsx; Android Back closes it.
 */
export default function RemoveSavedSheet({ open, name, question, onConfirm, onCancel }: {
    open: boolean;
    /** The question (default: "Remove this saved calculation?"). */
    question?: string;
    /** What is being removed, shown above the buttons (the save's name or the calculator's name). */
    name: string;
    onConfirm: () => void;
    onCancel: () => void;
}) {
    const { t } = useTranslation();
    const q = question || t('saved.removeQuestion');
    useBackClose(open, onCancel);
    return (
        <AnimatePresence>
            {open && (
                <>
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black/50 z-[10000]" onClick={onCancel} />
                    <motion.div
                        initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
                        transition={{ type: 'spring', damping: 25, stiffness: 300 }}
                        role="dialog" aria-modal="true" aria-label={q}
                        className="fixed inset-x-0 bottom-0 z-[10001] rounded-t-3xl p-5 space-y-2 mx-auto w-full max-w-[428px] bg-card"
                        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 16px) + 24px)' }}
                    >
                        <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-600 mx-auto mb-3" />
                        <p className="text-sm font-bold break-words text-foreground">{q}</p>
                        <p className="text-xs mb-3 break-words text-muted-foreground">{name}</p>
                        <button onClick={onConfirm}
                            className="w-full flex items-center gap-3 p-3.5 rounded-xl border border-red-500/20 text-sm font-medium text-red-500 active:scale-95 transition-transform"
                        >
                            <Trash2 size={16} /> {t('common.remove')}
                        </button>
                        <button onClick={onCancel}
                            className="w-full py-3 rounded-xl text-sm font-bold border border-border text-muted-foreground mt-2 active:scale-95 transition-transform"
                        >
                            {t('common.cancel')}
                        </button>
                    </motion.div>
                </>
            )}
        </AnimatePresence>
    );
}
