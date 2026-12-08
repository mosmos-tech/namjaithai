import type { AppProps } from "next/app";
import { OfflineSosHomeSupport } from "@/features/sos/components/OfflineSosHomeSupport";
// TF-85: หน้าแรกใช้ CSS ที่สแกนเฉพาะไฟล์ของหน้าแรก (globals.css มี class ของทุกหน้า หน้าแรกจะโตตาม)
import "./home.css";

export default function App({ Component, pageProps }: AppProps) {
  return (
    <>
      <OfflineSosHomeSupport />
      <Component {...pageProps} />
    </>
  );
}
