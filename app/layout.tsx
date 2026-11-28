import './globals.css';
import type { Metadata } from 'next';
export const metadata: Metadata = { title: 'AL HAITHAM AI OFFICE', description: 'المكتب التنفيذي الذكي لمجموعة الهيثم للذكاء الاصطناعي', manifest: '/manifest.json' };
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="ar" dir="rtl"><body>{children}</body></html>; }
