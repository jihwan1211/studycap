import type {Metadata} from "next";
import {headers} from "next/headers";

export async function shareMetadata(
  title: string,
  description: string,
  image: string,
): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("host");
  const protocol = requestHeaders.get("x-forwarded-proto") === "http" ? "http" : "https";
  const imageUrl = host ? new URL(image, `${protocol}://${host}`) : undefined;

  return {
    title,
    description,
    openGraph: {
      type: "website",
      locale: "ko_KR",
      siteName: "스터디 캡슐 옥길",
      title,
      description,
      images: imageUrl ? [{url: imageUrl, width: 1200, height: 630, alt: title}] : undefined,
    },
  };
}
