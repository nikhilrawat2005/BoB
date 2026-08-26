# Bob Mobile — Setup Guide (Google Sign-In wali version)

## 0. Kya badla
- Login ab **email/password nahi, Google Sign-In** se hota hai (same Google
  account jo backend ke Firebase project mein enable hai).
- Backend mein **kuch change nahi karna** — `verifyIdToken` provider-agnostic
  hai, Google se aaya token bhi wahi check karta hai jo email/password wala
  karta tha.
- UI polish: session list mein avatar + last-updated time, empty states,
  chat bubbles rounded/asymmetric (WhatsApp jaisa feel), disabled send button
  jab tak text na ho, dark theme consistent.

---

## 1. Firebase Console mein Google Sign-In on karo
1. https://console.firebase.google.com → apna Bob project kholo
2. **Authentication → Sign-in method → Google → Enable**
3. Support email daal ke Save kar do

## 2. Client IDs lo (Google Cloud Console)
Firebase project se hi ek Google Cloud project bhi bana hota hai — usi mein jao:
https://console.cloud.google.com/apis/credentials (apna Bob project select karo)

Yahan 3 OAuth client IDs chahiye:

| Type | Kaise banega |
|---|---|
| **Web client** | Firebase khud ek "Web client (auto created by Google Service)" bana deta hai jab tum Google sign-in enable karte ho — usi ka Client ID copy kar lo. |
| **iOS client** | "Create Credentials → OAuth client ID → iOS" → Bundle ID: `com.nikhilrawat.bobmobile` |
| **Android client** | "Create Credentials → OAuth client ID → Android" → Package name: `com.nikhilrawat.bobmobile` + SHA-1 (niche step 4 dekho) |

## 3. `src/lib/constants.ts` mein daalo
```ts
export const BACKEND_URL = 'https://<tera-vercel-url>.vercel.app';
export const GOOGLE_WEB_CLIENT_ID = '<web-client-id>.apps.googleusercontent.com';
export const GOOGLE_IOS_CLIENT_ID = '<ios-client-id>.apps.googleusercontent.com';
export const GOOGLE_ANDROID_CLIENT_ID = '<android-client-id>.apps.googleusercontent.com';
```

## 4. SHA-1 fingerprint (Android client ke liye zaroori)
Expo Go se test karte waqt Expo ka shared debug keystore use hota hai — uska
SHA-1 fixed hai:
```
5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25
```
Ye Google Cloud Console → Android OAuth client mein SHA-1 field mein daal do.
(Jab tum baad mein `eas build` se apna standalone APK banaoge, tab uska apna
SHA-1 alag hoga — us waqt ek naya Android client add kar lena, ya EAS
credentials se SHA-1 nikaal ke yahi wala update kar dena.)

---

## 5. Run karna (development, Expo Go)
```bash
cd bob-mobile
npm install
npx expo start
```
Phone pe **Expo Go** app se QR scan karo. Google button dabao → login ho jayega.

> Agar `Continue with Google` dabane pe error aaye, sabse pehle
> `constants.ts` ke teeno client IDs aur `BACKEND_URL` dobara check karo —
> 90% issues yahin se aate hain.

---

## 6. Future mein easily update kaise karo

Do tarike hain — dono bina Play Store/App Store ke naye review ke chal jaate hain:

### A) Development ke waqt (roz-roz ka kaam)
Bas `npx expo start` chala ke code save karo — **hot reload** turant phone pe
dikha dega. Isme kuch publish/build nahi karna.

### B) Jab app already kisi ke phone pe install ho chuki ho (production-ish)
Iske liye **EAS Update** use karo (OTA update — bina naye APK/IPA ke JS code
push ho jata hai):

```bash
npm install -g eas-cli
eas login                # apna Expo account
eas update:configure     # ek baar setup
eas update --branch production --message "chat UI fix"
```
Jo bhi user pehle se app khola hua hai, agli baar app open karte hi naya
update automatically download ho jayega (`updates.fallbackToCacheTimeout: 0`
already `app.json` mein set hai).

> Note: OTA update sirf **JS/UI changes** ke liye kaam karta hai. Agar koi
> naya native package add karo (jaise koi naya Expo module), tab ek baar
> `eas build` se naya APK/IPA banana padega — uske baad se OTA phir se chalega.

### C) Naya standalone build (APK/IPA) banane ke liye
```bash
eas build --platform android --profile preview   # testing ke liye APK
eas build --platform android --profile production
eas build --platform ios --profile production
```
`eas build:configure` pehli baar chalao — ye `eas.json` bana dega.

---

## 7. Sab kuch ek jagah sync kaise ho raha hai
Web app aur ye mobile app dono same Firebase project + same `userId` use
karte hain. Backend Firestore mein `users/{userId}/...` collection mein hi
sab store hota hai, chahe request web se aaye ya phone se — isliye alag se
koi sync code nahi likhna pada, sirf same login (ab Google) use karna hai.
