import type {ReactNode} from "react";
import {shareMetadata} from "@/lib/share-metadata.ts";
import "./globals.css";

export function generateMetadata() {
  return shareMetadata(
    "스터디 캡슐 옥길 — 나만의 몰입 공간",
    "스터디 캡슐 옥길의 1인 학습 공간을 둘러보고 이용 안내를 확인하세요.",
    "/share/studycap.jpg",
  );
}
export default function RootLayout({children}: {children: ReactNode}) { return <html lang="ko"><head><link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" /></head><body>{children}</body></html>; }
