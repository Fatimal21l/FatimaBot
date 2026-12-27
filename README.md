# FatimaBot

An AI chat app with user accounts, saved conversations, image input and voice input. Built with **React 19**, **TypeScript**, **Vite** and a small **Node.js** server that talks to the Google Gemini API and stores data in **SQLite**.

> The Gemini API key lives only on the server. It is never sent to the browser.

## Screenshots

**Desktop**

![Desktop home](docs/WebHomePage.png)
![Desktop chat](docs/WebChatPage.png)

**Mobile**

![Mobile home](docs/Home.jpeg)
![Mobile chat](docs/Chat.jpeg)

## Features

- **Accounts:** sign up, log in and log out. Every user sees only their own conversations.
- **Saved history:** conversations and attached images are stored per user in SQLite.
- **Image input:** attach an image; it is resized in the browser (max 1280 px) before upload.
- **Voice input:** record from the microphone and the speech is transcribed into the text box (Arabic and English).
- **Chat UI:** dark theme, chat bubbles, responsive layout.

## Tech stack

| Layer | Tools |
|---|---|
| Frontend | React 19, TypeScript, Vite, CSS |
| Backend | Node.js (`node:http`), SQLite (`node:sqlite`) |
| AI | Google Gemini API (REST) |
| Tooling | oxlint, `tsc --noEmit` |

## Getting started

**Requirements:** Node.js 22.13 or newer.

```bash
git clone https://github.com/Fatimal21l/FatimaBot.git
cd FatimaBot
npm install
cp .env.example .env     # then add your Gemini API key to .env
npm run dev
```

Open http://localhost:5173. The database file is created automatically at `data/chat.db`.

### Environment variables

| Variable | Description | Default |
|---|---|---|
| `GEMINI_API_KEY` | Your Gemini API key (required) | none |
| `GEMINI_MODEL` | Gemini model name | see `.env.example` |
| `PORT` | Server port | `3001` |
| `HOST` | Server host (use `0.0.0.0` in production) | `127.0.0.1` |
| `DB_PATH` | SQLite file path | `data/chat.db` |
| `TRUST_PROXY` | Number of reverse proxies in front of the server (`0` = none) | `0` |

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the API server and the Vite dev server together |
| `npm run typecheck` | Type-checks the frontend with TypeScript |
| `npm run lint` | Lints with oxlint |
| `npm run build` | Builds the frontend into `dist/` |
| `npm start` | Runs the production server (serves `dist/` and the API) |

## Project structure

```
server/index.js          API: auth, chat, history, image/audio handling, Gemini calls
src/
  config/gemini.ts       Typed API client used by the frontend
  context/               App state (React Context) and the useAppContext hook
  component/             Auth, Main (chat) and Sidebar components
  utils/                 Image resizing, audio recording and WAV encoding, error helpers
  types.ts               Shared types (User, ChatItem, ...)
scripts/dev.js           Runs server and client with one command
```

## Security

- **Passwords** are never stored as plain text. They are hashed with scrypt and a random salt.
- **Sessions** use a random token in an HttpOnly cookie. Only a hash of the token is stored in the database.
- **Rate limiting** on login, signup and chat to slow down brute-force attempts.
- **Security headers** on every response (CSP, X-Frame-Options and others).
- **Uploads:** images are checked by their real file signature, and only the owner can download them.
- **Output:** model replies are HTML-escaped before they are rendered.
- **Secrets:** the API key stays in `.env` on the server and is never committed.

## Deployment notes

The app is a long-running Node server with a SQLite file, so it needs a host that runs Node continuously (for example Render, Railway or Fly.io) and a persistent disk. Static-only hosts and serverless platforms are not enough on their own. Behind a reverse proxy, set `TRUST_PROXY` to the number of proxies. The microphone only works on HTTPS or `localhost`.

## Roadmap

- [ ] Multi-turn memory (send previous messages to the model) with separate conversations
- [ ] Render model output as Markdown (code blocks, lists)
- [ ] Delete conversations and delete account
- [ ] Server rewritten in TypeScript with Zod validation
- [ ] Automated tests and CI (Vitest, GitHub Actions)
- [ ] PostgreSQL and a live deployment

## License

MIT