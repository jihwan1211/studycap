import type {Metadata} from "next";
import {shareMetadata} from "@/lib/share-metadata.ts";
import ParkingLookup from "./parking-lookup";

export async function generateMetadata(): Promise<Metadata> {
  const metadata = await shareMetadata(
    "주차 시간 조회 — 스터디 캡슐 옥길",
    "회원 전화번호로 독서실 이용 시간과 등록할 주차 시간을 확인하고, 차량번호로 주차 할인을 등록하세요.",
    "/share/parking.jpg",
  );
  return {...metadata, robots: {index: false, follow: false}};
}

export default function ParkingPage() {
  return <>
    <header><a className="brand" href="/">스터디 캡슐 옥길</a></header>
    <main className="pk-main"><ParkingLookup /></main>
  </>;
}
