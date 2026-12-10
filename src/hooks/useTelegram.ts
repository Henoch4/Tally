import { useEffect, useState } from "react";

declare global {
  interface Window {
    Telegram?: {
      WebApp: {
        initData: string;
        initDataUnsafe: {
          user?: {
            id: number;
            first_name: string;
            last_name?: string;
            username?: string;
            language_code: string;
            is_premium?: boolean;
          };
          chat_instance?: string;
          chat_type?: string;
          start_param?: string;
        };
        version: string;
        platform: string;
        colorScheme: "light" | "dark";
        themeParams: {
          bg_color?: string;
          button_color?: string;
          button_text_color?: string;
          secondary_button_color?: string;
          secondary_button_text_color?: string;
          link_color?: string;
          header_bg_color?: string;
        };
        isExpanded: boolean;
        ready: () => void;
        expand: () => void;
        close: () => void;
        toggleMainButton: () => void;
        enableClosingConfirmation: () => void;
        disableClosingConfirmation: () => void;
        sendMessage: (text: string) => void;
        setHeaderTitle: (text: string) => void;
        setMainButtonText: (text: string) => void;
        showMainButton: () => void;
        hideMainButton: () => void;
        showBackButton: () => void;
        hideBackButton: () => void;
        showAlert: (message: string, callback?: () => void) => void;
        showConfirm: (message: string, callback?: (confirmed: boolean) => void) => void;
        showPopup: (params: {
          title?: string;
          message: string;
          buttons?: Array<{ text: string; action?: () => void }>;
        }) => void;
        showScanQrPopup: (text?: string) => void;
        closeScanQrPopup: () => void;
        openLink: (url: string) => void;
        openTelegramLink: (url: string, options?: { write_access?: boolean }) => void;
        openInvoice: (options: {
          start_param: string;
        }) => void;
      };
    };
  }
}

export function useTelegram() {
  const [twa, setTwa] = useState<any>(null);
  const [initData, setInitData] = useState<string | null>(null);
  const [user, setUser] = useState<{
    id: number;
    first_name: string;
    last_name?: string;
    username?: string;
    language_code: string;
    is_premium?: boolean;
  } | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined" && window.Telegram?.WebApp) {
      const twa = window.Telegram.WebApp;
      setTwa(twa);
      setInitData(twa.initData);
      if (twa.initDataUnsafe.user) {
        setUser(twa.initDataUnsafe.user);
      }
      twa.ready();
      twa.expand();
    }
  }, []);

  return {
    twa,
    initData,
    user,
    isTelegram: typeof window !== "undefined" && !!window.Telegram?.WebApp,
  };
}
