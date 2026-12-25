# Bob Mobile — Setup & Usage Guide

Bob Mobile ek fast aur polished React Native (Expo) app hai jo aapke Bob backend (`https://bob-jade-tau.vercel.app`) aur Firebase Firestore se connected hai.

---

## 🔑 Login Options

Aap do tarike se login kar sakte hain:

1. **Email & Password (Direct & Instant)**:
   - Jo email aapne web app par banaya ya `.env` ke `ALLOWED_EMAILS` mein hai (jaise `nikhil2005114@gmail.com`, `nikhilrawat42005@gmail.com` etc.) usi se login/register karein.
   - Yeh bina kisi Google Cloud OAuth setup ke turant chalta hai.

2. **Continue with Google**:
   - Google OAuth ke zariye ek click mein login karne ke liye.
   - Client ID: `GOOGLE_WEB_CLIENT_ID` in `src/lib/constants.ts`.

---

## 🚀 App Kaise Run Karein

1. Terminal mein `bob-mobile` directory mein jayein:
   ```bash
   cd bob-mobile
   ```

2. Dependencies install karein (agar already nahi hain):
   ```bash
   npm install
   ```

3. Expo development server start karein:
   ```bash
   npx expo start
   ```

4. Apne Android / iOS phone par **Expo Go** app open karein aur terminal mein aane wala **QR Code** scan karein.

---

## 🔄 Web aur Mobile Sync Kaise Kaam Karta Hai

- Web app aur Mobile app dono same backend APIs (`/api/sessions`, `/api/chat`, `/api/memory`) aur same Firebase Auth use karte hain.
- Backend middleware me `ALLOWED_EMAILS` ke sabhi accounts ko `SHARED_ADMIN_ID` (`nikhil_master_workspace`) me map kiya jata hai.
- Is wajah se chahe aap laptop se chat karein ya phone se, aapke **saare chats, memory points, aur updates realtime sync rahenge**!
