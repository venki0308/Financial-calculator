import { motion, AnimatePresence } from 'framer-motion';
import { Share2, FileText, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePdfStore } from '../store/usePdfStore';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { FileOpener } from '@capacitor-community/file-opener';
import { useBackClose } from '../utils/backStack';

// Minimal toast fallback
function showToast(message: string, isError = false) {
    const old = document.getElementById('fncx-toast');
    if (old) old.remove();
    const t = document.createElement('div');
    t.id = 'fncx-toast';
    t.textContent = message;
    t.setAttribute('role', 'status');
    // Theme tokens: a fill and its own text colour (both themes pass 4.5:1). A long message wraps
    // inside the screen instead of running off it.
    t.className = `${isError ? 'bg-destructive text-destructive-foreground' : 'bg-success text-success-foreground'} shadow-2xl`;
    Object.assign(t.style, {
        position: 'fixed', bottom: '110px', left: '50%', transform: 'translateX(-50%)',
        padding: '12px 22px', borderRadius: '12px', fontSize: '14px', fontWeight: '600',
        zIndex: '99999', width: 'max-content', maxWidth: '90vw', overflowWrap: 'anywhere', textAlign: 'center',
    });
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 4000);
}

export function PdfActionSheet() {
    const { t } = useTranslation();
    const { isOpen, fileUri, fileName, hideActionSheet } = usePdfStore();

    // Android Back closes the sheet instead of leaving the screen.
    useBackClose(isOpen, hideActionSheet);

    const handleOpen = async () => {
        if (!fileUri) return;
        try {
            await FileOpener.open({
                filePath: fileUri,
                contentType: 'application/pdf',
            });
        } catch (e: any) {
            console.error('File open error', e);
            showToast(t('common.couldNotOpenPdf'), true);
        }
        hideActionSheet();
    };

    const handleShare = async () => {
        if (!fileUri || !fileName) return;
        try {
            const canShare = await Share.canShare();
            if (canShare.value) {
                await Share.share({
                    title: `FinCalix – ${fileName}`,
                    url: fileUri,
                    dialogTitle: t('common.sharePdf'),
                });
            } else {
                showToast(t('common.sharingNotSupported'), true);
            }
        } catch (e) {
            console.error('Share dismissed or failed', e);
        }
        hideActionSheet();
    };

    return (
        <AnimatePresence>
            {isOpen && (
                <>
                    {/* Backdrop */}
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 0.5 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 bg-black"
                        style={{ zIndex: 99999 }}
                        onClick={hideActionSheet}
                    />
                    {/* Bottom Sheet UI */}
                    <motion.div
                        initial={{ y: '100%' }}
                        animate={{ y: 0 }}
                        exit={{ y: '100%' }}
                        transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                        className="fixed bottom-0 left-0 right-0 bg-white dark:bg-card rounded-t-3xl shadow-2xl max-w-md mx-auto"
                        style={{
                            zIndex: 100000,
                            maxHeight: '70vh',
                            overflowY: 'auto',
                            paddingBottom: 'env(safe-area-inset-bottom, 24px)',
                        }}
                    >
                        <div className="p-6" style={{ minHeight: 200 }}>
                            <div className="flex items-start justify-between gap-3 mb-6">
                                <div className="min-w-0">
                                    <h3 className="text-lg font-bold text-slate-900 dark:text-foreground">{t('common.fileReady')}</h3>
                                    <p className="text-xs text-muted-foreground mt-0.5 break-all">{fileName}</p>
                                </div>
                                <button type="button" onClick={hideActionSheet} className="w-8 h-8 shrink-0 rounded-full bg-muted text-muted-foreground flex items-center justify-center">
                                    <X size={18} />
                                </button>
                            </div>

                            <div className="space-y-3">
                                <button onClick={handleOpen} className="w-full flex items-center gap-4 p-4 rounded-xl border border-slate-200 dark:border-border hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">
                                    <div className="w-10 h-10 rounded-full bg-indigo-50 dark:bg-indigo-500/10 flex items-center justify-center text-indigo-500">
                                        <FileText size={20} />
                                    </div>
                                    <div className="text-left">
                                        <p className="font-semibold text-slate-900 dark:text-foreground">{t('common.openDoc')}</p>
                                        <p className="text-xs text-muted-foreground">{t('common.viewPdf')}</p>
                                    </div>
                                </button>
                                
                                <button onClick={handleShare} className="w-full flex items-center gap-4 p-4 rounded-xl border border-slate-200 dark:border-border hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">
                                    <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-500/10 flex items-center justify-center text-emerald-500">
                                        <Share2 size={20} />
                                    </div>
                                    <div className="text-left">
                                        <p className="font-semibold text-slate-900 dark:text-foreground">{t('common.shareFile')}</p>
                                        <p className="text-xs text-muted-foreground">{t('common.shareVia')}</p>
                                    </div>
                                </button>
                            </div>
                        </div>
                    </motion.div>
                </>
            )}
        </AnimatePresence>
    );
}
