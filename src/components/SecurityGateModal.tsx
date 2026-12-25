import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import { Lang, type SecuritySettings } from '../domain/types';

export const SecurityGateModal: React.FC<{
  visible: boolean;
  lang: Lang;
  securitySettings: SecuritySettings;
  title: string;
  onUnlocked: () => void;
  onDismiss: () => void;
}> = ({ visible, lang, securitySettings, title, onUnlocked, onDismiss }) => {
  const [pinInput, setPinInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const sw = lang === Lang.SW;

  if (!visible) return null;

  const confirm = () => {
    if (!securitySettings.securityPin || pinInput === securitySettings.securityPin) {
      setPinInput('');
      setErrorMsg(null);
      onUnlocked();
    } else {
      setErrorMsg(sw ? 'PIN si sahihi' : 'Incorrect PIN');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="wp-card wp-modal-enter w-full max-w-sm space-y-4 p-6 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--wp-primary)]/30 bg-[var(--wp-primary)]/12">
            <Lock className="h-6 w-6 text-[var(--wp-primary)]" />
          </div>
          <h3 className="text-base font-black tracking-tight">{title}</h3>
          <p className="mt-1 text-xs text-[var(--wp-muted)]">
            {sw ? 'Weka PIN yako ya usalama (tarakimu 4) kuendelea.' : 'Enter your 4-digit security PIN to continue.'}
          </p>
        </div>

        <input
          type="password"
          inputMode="numeric"
          maxLength={4}
          value={pinInput}
          onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
          placeholder="••••"
          className="wp-input wp-tabular min-h-[48px] w-full px-3 py-2.5 text-center text-xl font-black tracking-[0.4em]"
        />

        {errorMsg && <p className="text-center text-xs font-semibold text-[var(--wp-error-text)]">{errorMsg}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              setPinInput('');
              setErrorMsg(null);
              onDismiss();
            }}
            className="wp-btn-secondary min-h-[42px] px-4 py-2 text-xs"
          >
            {sw ? 'Funga' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={pinInput.length !== 4}
            onClick={confirm}
            className="wp-btn-primary min-h-[42px] px-5 py-2 text-xs disabled:opacity-50"
          >
            {sw ? 'Thibitisha' : 'Unlock'}
          </button>
        </div>
      </div>
    </div>
  );
};
