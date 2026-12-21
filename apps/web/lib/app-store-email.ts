import {
  ANDROID_PLAY_STORE_URL,
  IOS_APP_STORE_URL,
} from "@/lib/mobile-store-urls";

export function appStoreEmailText(): string {
  return [
    "Keep tickets, events, payments, and fundraising in one place with the Heart & Hustle app.",
    `iPhone: ${IOS_APP_STORE_URL}`,
    `Android: ${ANDROID_PLAY_STORE_URL}`,
  ].join("\n");
}

export function appStoreEmailHtml(): string {
  return `<p>Keep tickets, events, payments, and fundraising in one place with the Heart &amp; Hustle app.</p><p><a href="${IOS_APP_STORE_URL}">Download on the App Store</a> · <a href="${ANDROID_PLAY_STORE_URL}">Get it on Google Play</a></p>`;
}
