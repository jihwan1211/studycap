import type {Metadata} from "next";
import {notFound} from "next/navigation";
import {checkRenewToken, listAccountLabels} from "@/lib/pickko-renew.ts";
import RenewForm from "./renew-form";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pickko 세션 갱신",
  robots: {index: false, follow: false},
  referrer: "no-referrer",
};

export default async function RenewPage({searchParams}: {searchParams: Promise<{t?: string | string[]}>}) {
  const {t} = await searchParams;
  const token = Array.isArray(t) ? t[0] : t;
  if (!(await checkRenewToken(token))) notFound();
  return <>
    <header><a className="brand" href="/">스터디 캡슐 옥길</a></header>
    <main className="pk-main"><RenewForm token={token as string} accounts={listAccountLabels()} /></main>
  </>;
}
