import type { LanguageCode } from './types';

export interface Translations {
  langName: string;
  yourTicket: string;
  nowServing: string;
  peopleAhead: string;
  estWait: string;
  min: string;
  yourTurnTitle: string;
  yourTurnSubtitle: string;
  getReadyTitle: string;
  getReadySubtitle: string;
  waitingStatus: string;
  pausedBanner: string;
  endedTitle: string;
  endedSubtitle: string;
  completedTitle: string;
  completedSubtitle: string;
  skippedTitle: string;
  skippedSubtitle: string;
  leftTitle: string;
  leftSubtitle: string;
  rejoinQueue: string;
  verificationHeading: string;
  verificationPlaceholder: string;
  saveInfo: string;
  savedInfo: string;
  stepBackBtn: string;
  leaveQueueBtn: string;
  notifyBtn: string;
  notifyEnabled: string;
  soundOn: string;
  soundOff: string;
  proceedTo: string;
  liveVerification: string;
  reconnecting: string;
  liveConnected: string;
  poweredBy: string;
  startYourOwn: string;
  enterCodePlaceholder: string;
  joinLine: string;
}

export const TRANSLATIONS: Record<LanguageCode, Translations> = {
  en: {
    langName: 'English',
    yourTicket: 'Your Ticket',
    nowServing: 'Now Serving',
    peopleAhead: 'People Ahead',
    estWait: 'Est. Wait',
    min: 'min',
    yourTurnTitle: "It's your turn!",
    yourTurnSubtitle: 'Show this live ticket screen at the desk for instant verification.',
    getReadyTitle: "You're up next",
    getReadySubtitle: 'Please head near the counter so you do not miss your call.',
    waitingStatus: 'In line · Updates automatically',
    pausedBanner: 'Queue is temporarily paused by the station host.',
    endedTitle: 'This session has ended',
    endedSubtitle: 'All queue tickets and personal details have been permanently cleared.',
    completedTitle: 'Visit completed',
    completedSubtitle: 'Thank you for using QueueR. Your ticket data will be cleared when this session closes.',
    skippedTitle: 'Ticket marked as no-show',
    skippedSubtitle: 'If you stepped away briefly, speak to the desk or rejoin the line below.',
    leftTitle: 'You left the queue',
    leftSubtitle: 'Your spot was released so the line keeps moving.',
    rejoinQueue: 'Rejoin Queue',
    verificationHeading: 'Details for Desk Verification',
    verificationPlaceholder: 'e.g., Tanvir — Blood test report',
    saveInfo: 'Update Info',
    savedInfo: 'Synced with desk',
    stepBackBtn: 'Let 1 person go ahead',
    leaveQueueBtn: 'Leave Queue',
    notifyBtn: 'Alert me when called',
    notifyEnabled: 'Alerts active',
    soundOn: 'Sound On',
    soundOff: 'Sound Muted',
    proceedTo: 'Proceed to',
    liveVerification: 'Live Verification Badge',
    reconnecting: 'Signal lost — reconnecting…',
    liveConnected: 'Live sync active',
    poweredBy: 'Powered by QueueR',
    startYourOwn: 'Start a free queue in 10 seconds',
    enterCodePlaceholder: '4-digit code',
    joinLine: 'Join Queue',
  },
  bn: {
    langName: 'বাংলা',
    yourTicket: 'আপনার সিরিয়াল',
    nowServing: 'এখন চলছে',
    peopleAhead: 'আপনার আগে',
    estWait: 'আনুমানিক সময়',
    min: 'মিনিট',
    yourTurnTitle: 'এখন আপনার পালা!',
    yourTurnSubtitle: 'যাচাইয়ের জন্য এই লাইভ স্ক্রিনটি কাউন্টারে দেখান।',
    getReadyTitle: 'প্রস্তুত থাকুন',
    getReadySubtitle: 'আপনার ডাক প্রায় চলে এসেছে, কাউন্টারের কাছে থাকুন।',
    waitingStatus: 'লাইনে আছেন · স্বয়ংক্রিয়ভাবে আপডেট হচ্ছে',
    pausedBanner: 'সার্ভিসটি সাময়িকভাবে বিরতিতে রয়েছে।',
    endedTitle: 'এই সেশনটি শেষ হয়েছে',
    endedSubtitle: 'সব সিরিয়াল এবং ব্যক্তিগত তথ্য স্থায়ীভাবে মুছে ফেলা হয়েছে।',
    completedTitle: 'সেবা সম্পন্ন হয়েছে',
    completedSubtitle: 'QueueR ব্যবহার করার জন্য ধন্যবাদ।',
    skippedTitle: 'আপনার ডাক মিস হয়েছে',
    skippedSubtitle: 'প্রয়োজনে কাউন্টারে কথা বলুন বা নতুন করে লাইনে যুক্ত হন।',
    leftTitle: 'আপনি লাইন থেকে বেরিয়ে গেছেন',
    leftSubtitle: 'আপনার জায়গা পরবর্তী ব্যক্তির জন্য ছেড়ে দেওয়া হয়েছে।',
    rejoinQueue: 'আবার লাইনে যুক্ত হন',
    verificationHeading: 'কাউন্টার যাচাইয়ের তথ্য',
    verificationPlaceholder: 'যেমন: তানভীর — রিপোর্ট দেখানো',
    saveInfo: 'তথ্য আপডেট করুন',
    savedInfo: 'কাউন্টারে সেভ হয়েছে',
    stepBackBtn: '১ জনকে আগে যেতে দিন',
    leaveQueueBtn: 'লাইন ছাড়ুন',
    notifyBtn: 'ডাকলে আমাকে জানান',
    notifyEnabled: 'অ্যালার্ট চালু আছে',
    soundOn: 'সাউন্ড চালু',
    soundOff: 'সাউন্ড বন্ধ',
    proceedTo: 'চলে আসুন',
    liveVerification: 'লাইভ ভেরিফিকেশন ব্যাজ',
    reconnecting: 'সংযোগ বিচ্ছিন্ন — পুনরায় চেষ্টা চলছে…',
    liveConnected: 'লাইভ সিঙ্ক চালু',
    poweredBy: 'QueueR দ্বারা পরিচালিত',
    startYourOwn: '১০ সেকেন্ডে ফ্রি কিউ শুরু করুন',
    enterCodePlaceholder: '৪-সংখ্যার কোড',
    joinLine: 'লাইনে যুক্ত হন',
  },
  hi: {
    langName: 'हिन्दी',
    yourTicket: 'आपका नंबर',
    nowServing: 'अभी चल रहा है',
    peopleAhead: 'आपसे आगे',
    estWait: 'अनुमानित समय',
    min: 'मिनट',
    yourTurnTitle: 'अब आपकी बारी है!',
    yourTurnSubtitle: 'सत्यापन के लिए यह लाइव स्क्रीन काउंटर पर दिखाएं।',
    getReadyTitle: 'तैयार रहें',
    getReadySubtitle: 'आपकी बारी आने वाली है, कृपया काउंटर के पास रहें।',
    waitingStatus: 'कतार में हैं · ऑटो-अपडेट चालू',
    pausedBanner: 'कतार अस्थायी रूप से रोकी गई है।',
    endedTitle: 'यह सत्र समाप्त हो गया है',
    endedSubtitle: 'सभी टिकट और व्यक्तिगत जानकारी स्थायी रूप से हटा दी गई है।',
    completedTitle: 'सेवा पूर्ण हुई',
    completedSubtitle: 'QueueR का उपयोग करने के लिए धन्यवाद।',
    skippedTitle: 'आपकी बारी छूट गई',
    skippedSubtitle: 'यदि आप थोड़ी देर के लिए गए थे, तो डेस्क पर बात करें या फिर से जुड़ें।',
    leftTitle: 'आपने कतार छोड़ दी',
    leftSubtitle: 'आपकी जगह अगले व्यक्ति को दे दी गई है।',
    rejoinQueue: 'फिर से कतार में जुड़ें',
    verificationHeading: 'काउंटर सत्यापन विवरण',
    verificationPlaceholder: 'उदा. रोहित — रिपोर्ट जांच',
    saveInfo: 'विवरण सहेजें',
    savedInfo: 'डेस्क से सिंक हुआ',
    stepBackBtn: '1 व्यक्ति को आगे जाने दें',
    leaveQueueBtn: 'कतार छोड़ें',
    notifyBtn: 'मेरी बारी आने पर सूचित करें',
    notifyEnabled: 'अलर्ट सक्रिय',
    soundOn: 'आवाज़ चालू',
    soundOff: 'आवाज़ बंद',
    proceedTo: 'कृपया यहाँ जाएं',
    liveVerification: 'लाइव सत्यापन बैज',
    reconnecting: 'कनेक्शन टूटा — पुनः जुड़ रहे हैं…',
    liveConnected: 'लाइव सिंक सक्रिय',
    poweredBy: 'QueueR द्वारा संचालित',
    startYourOwn: '10 सेकंड में मुफ्त कतार शुरू करें',
    enterCodePlaceholder: '4-अंकीय कोड',
    joinLine: 'कतार में जुड़ें',
  },
  es: {
    langName: 'Español',
    yourTicket: 'Tu Turno',
    nowServing: 'Atendiendo',
    peopleAhead: 'Delante de ti',
    estWait: 'Espera est.',
    min: 'min',
    yourTurnTitle: '¡Es tu turno!',
    yourTurnSubtitle: 'Muestra esta pantalla en vivo en el mostrador para verificación.',
    getReadyTitle: 'Eres el siguiente',
    getReadySubtitle: 'Acércate al mostrador para no perder tu llamada.',
    waitingStatus: 'En fila · Actualización en vivo',
    pausedBanner: 'La fila está pausada temporalmente por el anfitrión.',
    endedTitle: 'Esta sesión ha finalizado',
    endedSubtitle: 'Todos los turnos y datos personales se han eliminado permanentemente.',
    completedTitle: 'Atención completada',
    completedSubtitle: 'Gracias por usar QueueR.',
    skippedTitle: 'Turno marcado como ausente',
    skippedSubtitle: 'Si saliste un momento, habla con el mostrador o vuelve a unirte.',
    leftTitle: 'Saliste de la fila',
    leftSubtitle: 'Tu lugar fue liberado para que la fila avance.',
    rejoinQueue: 'Volver a la fila',
    verificationHeading: 'Datos para verificación en mostrador',
    verificationPlaceholder: 'ej., Sofía — Consulta general',
    saveInfo: 'Guardar datos',
    savedInfo: 'Sincronizado',
    stepBackBtn: 'Dejar pasar a 1 persona',
    leaveQueueBtn: 'Salir de la fila',
    notifyBtn: 'Avisarme al ser llamado',
    notifyEnabled: 'Alertas activas',
    soundOn: 'Sonido activo',
    soundOff: 'Silenciado',
    proceedTo: 'Dirígete a',
    liveVerification: 'Insignia en vivo',
    reconnecting: 'Sin señal — reconectando…',
    liveConnected: 'Sincronización en vivo',
    poweredBy: 'Con tecnología de QueueR',
    startYourOwn: 'Crea una fila gratis en 10 segundos',
    enterCodePlaceholder: 'Código de 4 dígitos',
    joinLine: 'Unirse a la fila',
  },
};
