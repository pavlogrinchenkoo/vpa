This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Environment setup

The app requires a Firebase Web App configuration at runtime. Create a `.env.local` file in the project root based on the example:

1. Copy the template

   ```bash
   cp docs/env.local.example .env.local
   ```

2. Fill in the values from Firebase Console → Project settings → General → Your apps (Web) → "SDK setup and configuration".

   Alternatively, via CLI:

   ```bash
   firebase apps:list
   firebase apps:sdkconfig web <APP_ID>
   ```

3. Restart the dev server after editing `.env.local`.

Required keys:

- `NEXT_PUBLIC_FB_API_KEY`
- `NEXT_PUBLIC_FB_AUTH_DOMAIN`
- `NEXT_PUBLIC_FB_PROJECT_ID`
- `NEXT_PUBLIC_FB_STORAGE_BUCKET`
- `NEXT_PUBLIC_FB_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FB_APP_ID`

Optional:

- `NEXT_PUBLIC_FUNCTIONS_BASE_URL` – override the Cloud Functions base (defaults to `https://us-central1-<projectId>.cloudfunctions.net`). For local emulators, set for example:

  ```bash
  NEXT_PUBLIC_FUNCTIONS_BASE_URL=http://127.0.0.1:5001/<projectId>/us-central1
  ```

If any required variable is missing, the app will fail early with a clear error message during startup.
