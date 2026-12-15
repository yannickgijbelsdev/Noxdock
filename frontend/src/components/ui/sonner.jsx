import { Toaster as Sonner, toast } from 'sonner';
import { CheckCircle } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { Info } from '@phosphor-icons/react/dist/csr/Info';
import { SpinnerGap } from '@phosphor-icons/react/dist/csr/SpinnerGap';
import { Warning } from '@phosphor-icons/react/dist/csr/Warning';
import { WarningCircle } from '@phosphor-icons/react/dist/csr/WarningCircle';
import { useTheme } from '../../lib/theme';

const icon = (Cmp, tone, spin) => (
  <span className={`clara-toast-icon clara-toast-icon--${tone}`}>
    <Cmp size={18} weight="regular" className={spin ? 'animate-spin' : undefined} />
  </span>
);

const Toaster = (props) => {
  const [theme] = useTheme();
  return (
    <Sonner
      theme={theme}
      position="top-center"
      offset={20}
      gap={10}
      visibleToasts={4}
      closeButton
      icons={{
        success: icon(CheckCircle, 'success'),
        error: icon(WarningCircle, 'error'),
        warning: icon(Warning, 'warning'),
        info: icon(Info, 'info'),
        loading: icon(SpinnerGap, 'info', true),
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast: 'clara-toast',
          title: 'clara-toast-title',
          description: 'clara-toast-desc',
          content: 'clara-toast-content',
          icon: 'clara-toast-iconslot',
          actionButton: 'clara-toast-action',
          cancelButton: 'clara-toast-cancel',
          closeButton: 'clara-toast-close',
        },
      }}
      {...props}
      richColors={false}
    />
  );
};

export { Toaster, toast };
