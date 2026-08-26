# Bob Mobile

Chat-only Expo (React Native) app jo tere existing Bob backend (Vercel) se
connect hoti hai — koi backend change nahi. Login **Google Sign-In** se hota
hai (same Firebase project), isliye sessions/memory web wale Bob ke saath hi
automatically shared rahenge.

**Poora setup (Google Sign-In config, run karna, aur future updates) → [SETUP.md](./SETUP.md) mein hai.**

Quick start:
```bash
npm install
npx expo start
```
Pehle `src/lib/constants.ts` mein `BACKEND_URL` aur Google client IDs bhar lena.
