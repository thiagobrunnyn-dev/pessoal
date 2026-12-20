import {MessageCircle} from 'lucide-react';
import styles from './public-home.module.css';

// Public WhatsApp destination explicitly confirmed by the owner.
// Do not fall back to a personal number or accept a number from the visitor.
export const COMMERCIAL_WHATSAPP = '5511999990000';
export function commercialWhatsAppHref(number: string): string | null {
  return /^55[1-9]\d{9,10}$/.test(number) ? `https://wa.me/${number}` : null;
}
export function CommercialWhatsApp({number = COMMERCIAL_WHATSAPP}: {number?: string}) {
  const href = commercialWhatsAppHref(number);
  return <div className={styles.whatsappContact}>
    {href ? <a className={styles.btn} href={href} target="_blank" rel="noopener noreferrer">Converse com nossa equipe <MessageCircle size={18} aria-hidden="true"/></a>
      : <button className={styles.btn} type="button" disabled aria-describedby="commercial-pending">Converse com nossa equipe <MessageCircle size={18} aria-hidden="true"/></button>}
    {!href && <p id="commercial-pending" className={styles.contactPrivacy}>Número comercial aguardando confirmação.</p>}
    <p className={styles.contactPrivacy}>O botão abre o WhatsApp. Você envia a mensagem quando quiser.</p>
  </div>;
}
