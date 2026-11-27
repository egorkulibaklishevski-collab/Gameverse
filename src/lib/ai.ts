import type { Game, GameMode } from "./supabase";
import { supabase } from "./supabase";

export type AiGameAction = "create" | "improve" | "fix";

export interface AiGameRequest {
  action: AiGameAction;
  prompt: string;
  mode: GameMode;
  gameId?: string;
  genre: string;
  style: string;
  difficulty: string;
}

function gameApiUrl(): string {
  if (import.meta.env.DEV) return "/api/ai/generate";

  const configuredUrl = import.meta.env.VITE_GAME_SERVER_URL;
  if (!configuredUrl) throw new Error("Не настроен адрес игрового сервера (VITE_GAME_SERVER_URL).");

  const url = new URL(configuredUrl);
  if (url.protocol === "ws:") url.protocol = "http:";
  else if (url.protocol === "wss:") url.protocol = "https:";
  else if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Адрес игрового сервера должен использовать ws:// или wss://.");
  }
  url.pathname = `${url.pathname.replace(/\/ws\/?$/, "").replace(/\/+$/, "")}/api/ai/generate`;
  url.search = "";
  url.hash = "";
  return url.toString();
}

function isGame(value: unknown): value is Game {
  if (!value || typeof value !== "object") return false;
  const game = value as Partial<Game>;
  return typeof game.id === "string"
    && typeof game.owner_id === "string"
    && typeof game.title === "string"
    && typeof game.description === "string"
    && Boolean(game.scene_data && typeof game.scene_data === "object")
    && (game.visibility === "private" || game.visibility === "public" || game.visibility === "unlisted")
    && typeof game.published === "boolean";
}

export async function generateGameWithAi(input: AiGameRequest): Promise<Game> {
  if (!supabase) throw new Error("Supabase не настроен.");
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!sessionData.session?.access_token) throw new Error("Для AI-создания игры необходимо войти в аккаунт.");

  const response = await fetch(gameApiUrl(), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${sessionData.session.access_token}`,
    },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(120_000),
  });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Игровой сервер вернул некорректный ответ (${response.status}).`);
  }
  if (!response.ok) {
    const message = payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
      ? payload.error
      : `AI-сервис недоступен (${response.status}).`;
    throw new Error(message);
  }
  if (!payload || typeof payload !== "object" || !("game" in payload) || !isGame(payload.game)) {
    throw new Error("Игровой сервер вернул некорректный игровой проект.");
  }
  return payload.game;
}
