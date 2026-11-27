import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Dispatch, FormEvent, ReactNode, SetStateAction } from "react";
import type { Session } from "@supabase/supabase-js";
import * as THREE from "three";
import * as Blockly from "blockly";
import "blockly/blocks";
import { javascriptGenerator } from "blockly/javascript";
import { AvatarPreview } from "./AvatarPreview";
import type { AvatarAppearance, AvatarWearable } from "./AvatarPreview";
import { supabase } from "./lib/supabase";
import { generateGameWithAi } from "./lib/ai";
import type { AiGameAction } from "./lib/ai";
import { GameScriptExecutionError, runGameScript } from "./lib/game-script";
import type { ScriptOutput } from "./lib/game-script";
import type { Achievement, DailyReward, Game, GameMode, InventoryEntry, PlatformSummary, Profile, SceneObject, SceneGroup, ToolboxCategory, ToolboxModel, UGCItem, ScriptLanguage, UserRole } from "./lib/supabase";
import { isLanguagePreference, languageLabels, resolveLanguage, supportedLanguages, translate } from "./lib/i18n";
import type { LanguagePreference, SupportedLanguage, TranslationKey } from "./lib/i18n";

type Page = "discover" | "create" | "ai" | "profile" | "admin" | "settings";

interface SavedAccount {
  id: string;
  email: string;
  displayName: string;
}

interface I18nContextValue {
  language: SupportedLanguage;
  t: (key: TranslationKey) => string;
}

const I18nContext = createContext<I18nContextValue>({
  language: "en",
  t: (key) => translate("en", key),
});

function useI18n() {
  return useContext(I18nContext);
}

const LANGUAGE_STORAGE_KEY = "gameverse.language-preference";
const GUEST_LANGUAGE_PENDING_KEY = "gameverse.guest-language-pending";
const ACCOUNTS_STORAGE_KEY = "gameverse.saved-accounts";
const DEFAULT_AVATAR_APPEARANCE: AvatarAppearance = { rigType: "R15", skinColor: "#e4b994", bodyScale: 1, motion: "Idle" };

function isAvatarMotion(value: unknown): value is AvatarAppearance["motion"] {
  return value === "Idle" || value === "Walk" || value === "Run" || value === "Jump" || value === "Fall" || value === "Dance";
}

function parseAvatarAppearance(value: unknown): AvatarAppearance {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...DEFAULT_AVATAR_APPEARANCE };
  const record = value as Record<string, unknown>;
  return {
    rigType: record.rigType === "R6" ? "R6" : "R15",
    skinColor: typeof record.skinColor === "string" && /^#[\da-f]{6}$/i.test(record.skinColor)
      ? record.skinColor : DEFAULT_AVATAR_APPEARANCE.skinColor,
    bodyScale: typeof record.bodyScale === "number" && Number.isFinite(record.bodyScale)
      ? Math.min(1.4, Math.max(0.7, record.bodyScale)) : DEFAULT_AVATAR_APPEARANCE.bodyScale,
    motion: isAvatarMotion(record.motion) ? record.motion : DEFAULT_AVATAR_APPEARANCE.motion,
  };
}

function avatarItemPreview(category: string, name: string): string {
  const colors: Record<string, string> = {
    Shirts: "#6254bd", Pants: "#354a68", "T-Shirts": "#e27b32", "Layered Clothing": "#554d78",
    Jackets: "#48536d", Hoodies: "#514b80", Shoes: "#496b60", Hair: "#9b6848",
    Hats: "#657447", Faces: "#d8aa77", Glasses: "#555869", Accessories: "#b18345",
    "Back Accessories": "#496b7c", "Shoulder Accessories": "#8f7353", "Neck Accessories": "#9b5b67",
  };
  const color = colors[category] ?? "#6657bf";
  const safeName = name.replace(/[&<>"']/g, "").slice(0, 22);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 110"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#34304b"/><stop offset="1" stop-color="#171922"/></linearGradient></defs><rect width="160" height="110" rx="14" fill="url(#g)"/><circle cx="80" cy="42" r="20" fill="#e4b994"/><path d="M47 98c3-26 14-38 33-38s30 12 33 38" fill="${color}"/><path d="M64 40h8m16 0h8" stroke="#262631" stroke-width="4" stroke-linecap="round"/><text x="80" y="106" fill="#f3f0ff" font-family="sans-serif" font-size="8" text-anchor="middle">${safeName}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function readLanguagePreference(): LanguagePreference {
  try {
    const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return isLanguagePreference(stored) ? stored : "auto";
  } catch {
    return "auto";
  }
}

function readGuestLanguagePreference(): LanguagePreference {
  try {
    const stored = localStorage.getItem(GUEST_LANGUAGE_PENDING_KEY);
    return isLanguagePreference(stored) ? stored : "auto";
  } catch {
    return "auto";
  }
}

function readSavedAccounts(): SavedAccount[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(ACCOUNTS_STORAGE_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.reduce<SavedAccount[]>((accounts, item) => {
      if (typeof item?.id === "string" && typeof item?.email === "string" && typeof item?.displayName === "string") {
        accounts.push({
          id: item.id.slice(0, 64),
          email: item.email.slice(0, 320),
          displayName: item.displayName.slice(0, 40),
        });
      }
      return accounts;
    }, []).slice(0, 10);
  } catch {
    return [];
  }
}

const defaultScene: { objects: SceneObject[] } = {
  objects: [{ id: "starter-block", name: "Part", type: "box", position: [0, 0.5, 0], size: [1, 1, 1], rotation: [0, 0, 0], color: "#7c5cff", material: "Plastic", transparency: 0, anchored: true, collision: true, visible: true }],
};

function parseUserRole(value: unknown): UserRole {
  if (value === "OWNER" || value === "ADMIN" || value === "CREATOR" || value === "USER") return value;
  throw new Error("Для аккаунта не найдена допустимая роль.");
}

async function loadVerifiedProfile(userId: string): Promise<Profile> {
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!authData.user || authData.user.id !== userId) {
    throw new Error("Authenticated user changed before the profile role could be verified.");
  }

  const [profileResult, roleResult] = await Promise.all([
    supabase.from("profiles")
      .select("id,display_name,username,username_changed_at,character_name,role,created_at,language_preference,theme,background_settings,last_seen_at")
      .eq("id", authData.user.id)
      .maybeSingle(),
    supabase.rpc("current_user_role"),
  ]);
  if (profileResult.error) throw profileResult.error;
  if (roleResult.error) throw roleResult.error;
  const profileData = profileResult.data;
  if (!profileData || profileData.id !== authData.user.id) {
    throw new Error("The authenticated user's profile could not be verified.");
  }

  const roleRpcValue = parseUserRole(roleResult.data);
  const profileRole = ["OWNER", "ADMIN", "CREATOR", "USER"].includes(profileData.role)
    ? parseUserRole(profileData.role)
    : null;
  const resolvedRole: UserRole = roleRpcValue === "OWNER" || profileRole === "OWNER"
    ? "OWNER"
    : roleRpcValue;

  if (import.meta.env.DEV) {
    console.debug("[GameWorld role verification]", {
      authenticatedUuid: authData.user.id,
      profilesRole: profileData.role,
      roleRpcValue,
      resolvedRole,
    });
  }

  return {
    id: profileData.id,
    display_name: profileData.display_name,
    username: profileData.username,
    username_changed_at: profileData.username_changed_at,
    character_name: profileData.character_name,
    role: resolvedRole,
    created_at: profileData.created_at,
    language_preference: isLanguagePreference(profileData.language_preference) ? profileData.language_preference : "auto",
    theme: profileData.theme,
    background_settings: profileData.background_settings ?? {},
    last_seen_at: profileData.last_seen_at,
  };
}

function userRoleLabel(role: UserRole): string {
  if (role === "OWNER") return "OWNER — владелец платформы";
  if (role === "ADMIN") return "ADMIN — администратор";
  if (role === "CREATOR") return "CREATOR — создатель игр";
  return "USER — обычный пользователь";
}

function isGameMode(value: string): value is GameMode {
  return value === "2d" || value === "3d";
}

function isScriptLanguage(value: string): value is ScriptLanguage {
  return value === "lua" || value === "python" || value === "javascript" || value === "blocks";
}

function getErrorMessage(cause: unknown, fallback: string): string {
  if (cause instanceof Error) return cause.message;
  if (typeof cause === "object" && cause !== null && "message" in cause && typeof cause.message === "string") {
    return cause.message;
  }
  return fallback;
}

interface SceneSnapshot {
  objects: SceneObject[];
  groups: SceneGroup[];
}

function cloneObject(item: SceneObject): SceneObject {
  return {
    ...item,
    position: [...item.position],
    rotation: item.rotation ? [...item.rotation] : [0, 0, 0],
    size: item.size ? [...item.size] : [1, 1, 1],
  };
}

function normalizeObject(item: SceneObject, index: number): SceneObject {
  return {
    ...item,
    id: item.id ?? `object-${crypto.randomUUID()}`,
    name: item.name ?? (item.type === "box" ? "Part" : `${item.type.charAt(0).toUpperCase()}${item.type.slice(1)} ${index + 1}`),
    position: item.position ?? [0, 0.5, 0],
    rotation: item.rotation ?? [0, 0, 0],
    size: item.size ?? [1, 1, 1],
    material: item.material ?? "Plastic",
    transparency: item.transparency ?? 0,
    anchored: item.anchored ?? true,
    collision: item.collision ?? true,
    visible: item.visible ?? true,
  };
}

function starterToolboxModels(): ToolboxModel[] {
  const now = new Date().toISOString();
  return [
    { id: "starter-house", name: "Крошечный дом", author: "GameWorld", category: "Houses", description: "Дом из блоков с крышей.", publishedAt: now, uses: 128, objects: [
      normalizeObject({ type: "box", name: "Корпус", position: [0, 1, 0], size: [4, 2, 3], color: "#d69a62", material: "Wood" }, 0),
      normalizeObject({ type: "wedge", name: "Крыша", position: [0, 2.45, 0], size: [4.2, 1.2, 3.2], rotation: [0, 0, 0], color: "#7a4d3b", material: "Brick" }, 1),
    ] },
    { id: "starter-tree", name: "Сосна", author: "GameWorld", category: "Trees", description: "Простое низкополигональное дерево.", publishedAt: now, uses: 96, objects: [
      normalizeObject({ type: "cylinder", name: "Ствол", position: [0, 1, 0], size: [0.8, 2, 0.8], color: "#7a4a31", material: "Wood" }, 0),
      normalizeObject({ type: "cone", name: "Хвоя", position: [0, 3, 0], size: [2.2, 3, 2.2], color: "#3f9a64", material: "Grass" }, 1),
    ] },
  ];
}

function starterScript(mode: GameMode, language: Exclude<ScriptLanguage, "blocks">): string {
  if (language === "python") {
    return mode === "2d"
      ? 'rect(0, 0, "#7c5cff")\ncircle(1, 0, "#31d6a0")'
      : 'box(0, 0, 0, "#7c5cff")\nsphere(1, 0, 0, "#31d6a0")';
  }
  if (language === "javascript") {
    return mode === "2d"
      ? 'game.rect(0, 0, "#7c5cff");\ngame.circle(1, 0, "#31d6a0");'
      : 'game.box(0, 0, 0, "#7c5cff");\ngame.sphere(1, 0, 0, "#31d6a0");';
  }
  return mode === "2d"
    ? 'Print("Hello world")\ngame.rect(0, 0, "#7c5cff")\ngame.circle(1, 0, "#31d6a0")'
    : 'Print("Hello world")\ngame.box(0, 0, 0, "#7c5cff")\ngame.sphere(1, 0, 0, "#31d6a0")';
}

function registerGameBlocks() {
  if (Blockly.Blocks["game_rect"]) return;
  const defineShapeBlock = (
    type: string,
    title: string,
    fields: Array<[string, number]>,
    api: string,
  ) => {
    Blockly.Blocks[type] = {
      init() {
        const input = this.appendDummyInput().appendField(title);
        fields.forEach(([name, value]) => {
          input.appendField(new Blockly.FieldNumber(value), name);
        });
        this.setPreviousStatement(true);
        this.setNextStatement(true);
        this.setColour(265);
      },
    };
    javascriptGenerator.forBlock[type] = (block) => {
      const values = fields.map(([name]) => Number(block.getFieldValue(name)) || 0);
      const color = JSON.stringify(type === "game_rect" || type === "game_box" ? "#7c5cff" : "#31d6a0");
      return `game.${api}(${[...values, color].join(", ")});\n`;
    };
  };
  defineShapeBlock("game_rect", "2D прямоугольник", [["X", 0], ["Y", 0]], "rect");
  defineShapeBlock("game_circle", "2D круг", [["X", 1], ["Y", 0]], "circle");
  defineShapeBlock("game_box", "3D куб", [["X", 0], ["Y", 0], ["Z", 0]], "box");
  defineShapeBlock("game_sphere", "3D сфера", [["X", 1], ["Y", 0], ["Z", 0]], "sphere");
  const simpleBlocks: Array<[string, string, string]> = [
    ["game_event_start", "При старте", "game.eventStart();"],
    ["game_move", "Переместить на X", "game.move(1, 0, 0);"],
    ["game_variable", "Создать переменную", "let gameValue = 0;"],
    ["game_condition", "Если истина", "if (true) {"],
    ["game_loop", "Повторить 10 раз", "for (let i = 0; i < 10; i++) {"],
    ["game_math", "Сложить числа", "const gameMath = 1 + 1;"],
    ["game_find", "Найти объект", "game.find(\"Block\");"],
    ["game_player", "Действие игрока", "game.playerAction();"],
    ["game_physics", "Применить физику", "game.physics();"],
    ["game_sound", "Воспроизвести звук", "game.sound();"],
  ];
  simpleBlocks.forEach(([type, title, code]) => {
    Blockly.Blocks[type] = {
      init() {
        this.appendDummyInput().appendField(title);
        this.setPreviousStatement(type === "game_condition" || type === "game_loop" ? false : true);
        this.setNextStatement(type === "game_condition" || type === "game_loop" ? false : true);
        this.setColour(type.includes("event") ? 30 : type.includes("player") ? 230 : 160);
      },
    };
    javascriptGenerator.forBlock[type] = () => code.endsWith("{") ? `${code}\n}\n` : `${code}\n`;
  });
}

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const sessionUserIdRef = useRef<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [languagePreference, setLanguagePreference] = useState<LanguagePreference>(readLanguagePreference);
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>(readSavedAccounts);
  const [games, setGames] = useState<Game[]>([]);
  const [page, setPage] = useState<Page>("discover");
  const [selectedGame, setSelectedGame] = useState<Game | null>(null);
  const [achievements, setAchievements] = useState<Achievement[]>([]);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(true);
  const [error, setError] = useState("");
  const language = resolveLanguage(languagePreference);
  const i18n = useMemo<I18nContextValue>(() => ({
    language,
    t: (key) => translate(language, key),
  }), [language]);
  const withI18n = (content: ReactNode) => <I18nContext.Provider value={i18n}>{content}</I18nContext.Provider>;

  useEffect(() => {
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, languagePreference);
    } catch (cause) {
      setError(getErrorMessage(cause, "Не удалось сохранить язык на этом устройстве."));
    }
  }, [languagePreference]);

  useEffect(() => {
    try {
      localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(savedAccounts));
    } catch (cause) {
      setError(getErrorMessage(cause, "Не удалось сохранить список аккаунтов на этом устройстве."));
    }
  }, [savedAccounts]);

  const loadGames = useCallback(async (userId: string) => {
    if (!supabase) return;
    const { data, error: queryError } = await supabase
      .from("games")
      .select("id,owner_id,title,description,scene_data,cover_url,visibility,published,created_at")
      .or(`published.eq.true,owner_id.eq.${userId}`)
      .order("created_at", { ascending: false });
    if (queryError) throw queryError;
    setGames((data ?? []) as Game[]);
  }, []);

  const loadProfile = useCallback(async (userId: string) => {
    const data = await loadVerifiedProfile(userId);
    const accountLanguage = data.language_preference;
    const guestLanguage = readGuestLanguagePreference();
    if (accountLanguage === "auto" && guestLanguage !== "auto") {
      if (!supabase) throw new Error("Supabase is not configured.");
      const { error: languageError } = await supabase
        .from("profiles")
        .update({ language_preference: guestLanguage })
        .eq("id", userId);
      if (languageError) throw languageError;
      setLanguagePreference(guestLanguage);
    } else {
      setLanguagePreference(accountLanguage);
    }
    try {
      localStorage.removeItem(GUEST_LANGUAGE_PENDING_KEY);
    } catch (cause) {
      throw new Error(getErrorMessage(cause, "Не удалось очистить гостевую настройку языка."));
    }
    return {
      profile: {
        ...data,
        language_preference: accountLanguage === "auto" && guestLanguage !== "auto" ? guestLanguage : accountLanguage,
      },
      languagePreference: accountLanguage === "auto" && guestLanguage !== "auto" ? guestLanguage : accountLanguage,
    };
  }, []);

  const loadAchievements = useCallback(async (userId: string) => {
    if (!supabase) return;
    const { data: earned, error: earnedError } = await supabase
      .from("user_achievements")
      .select("achievement_id")
      .eq("user_id", userId);
    if (earnedError) throw earnedError;
    const ids = (earned ?? []).map((row) => row.achievement_id);
    if (ids.length === 0) {
      setAchievements([]);
      return;
    }
    const { data, error: queryError } = await supabase
      .from("achievements")
      .select("id,name,description")
      .in("id", ids);
    if (queryError) throw queryError;
    setAchievements((data ?? []).map(({ id, name, description }) => ({
      id,
      title: name,
      description,
    })));
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let active = true;
    const client = supabase;
    client.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setError(sessionError.message);
      sessionUserIdRef.current = data.session?.user.id ?? null;
      setSession(data.session);
      setLoading(false);
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => {
      const nextUserId = nextSession?.user.id ?? null;
      if (sessionUserIdRef.current !== nextUserId) {
        sessionUserIdRef.current = nextUserId;
        setProfile(null);
        setProfileLoading(Boolean(nextUserId));
        setGames([]);
        setAchievements([]);
        setSelectedGame(null);
        setPage("discover");
        if (nextUserId) setLanguagePreference("auto");
      }
      setSession(nextSession);
      if (!nextSession) setLanguagePreference("auto");
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user.id) {
      setProfile(null);
      setProfileLoading(false);
      return;
    }
    let active = true;
    const userId = session.user.id;
    setProfileLoading(true);
    void loadProfile(userId)
      .then(({ profile: loadedProfile, languagePreference: loadedLanguage }) => {
        if (!active) return;
        setProfile(loadedProfile);
        setLanguagePreference(loadedLanguage);
      })
      .catch((cause: unknown) => {
        if (active) setError(getErrorMessage(cause, "Не удалось загрузить данные."));
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });
    void Promise.all([loadGames(userId), loadAchievements(userId)])
      .catch((cause: unknown) => {
        if (active) setError(getErrorMessage(cause, "Не удалось загрузить данные."));
      });
    return () => {
      active = false;
    };
  }, [session?.user.id, loadAchievements, loadGames, loadProfile]);

  useEffect(() => {
    if (!session?.user.id || !profile) return;
    const identity: SavedAccount = {
      id: session.user.id,
      email: session.user.email ?? "",
      displayName: profile.display_name ?? profile.username ?? session.user.email ?? "GameWorld",
    };
    setSavedAccounts((accounts) => {
      const next = [identity, ...accounts.filter((account) => account.id !== identity.id)].slice(0, 10);
      return next;
    });
  }, [session?.user.email, session?.user.id, profile?.display_name]);

  useEffect(() => {
    if (!supabase || !session?.user.id) return;
    const userId = session.user.id;
    let active = true;
    const refreshRole = async () => {
      try {
        const freshProfile = await loadVerifiedProfile(userId);
        if (active) {
          setProfile((current) => current?.id === userId
            ? { ...current, role: freshProfile.role }
            : current);
        }
      } catch (cause) {
        if (active) setError(getErrorMessage(cause, "Не удалось обновить роль аккаунта."));
      }
    };
    const timer = window.setInterval(() => void refreshRole(), 30_000);
    window.addEventListener("focus", refreshRole);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshRole);
    };
  }, [session?.user.id]);

  const changeLanguagePreference = async (next: LanguagePreference) => {
    if (session?.user.id && supabase) {
      const { error: updateError } = await supabase
        .from("profiles")
        .update({ language_preference: next })
        .eq("id", session.user.id);
      if (updateError) throw updateError;
      setProfile((current) => current ? { ...current, language_preference: next } : current);
    } else {
      try {
        localStorage.setItem(GUEST_LANGUAGE_PENDING_KEY, next);
      } catch (cause) {
        throw new Error(getErrorMessage(cause, "Не удалось сохранить гостевой язык."));
      }
    }
    setLanguagePreference(next);
  };

  const switchAccount = async (email: string) => {
    if (!supabase) return;
    try {
      sessionStorage.setItem("gameverse.next-account-email", email);
      const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
      if (signOutError) throw signOutError;
    } catch (cause) {
      setError(getErrorMessage(cause, "Не удалось переключить аккаунт."));
    }
  };

  const addAccount = () => void switchAccount("");
  const removeSavedAccount = (id: string) => {
    if (id === session?.user.id) return;
    setSavedAccounts((accounts) => accounts.filter((account) => account.id !== id));
  };

  const signOutOthers = async () => {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut({ scope: "others" });
    if (signOutError) throw signOutError;
  };

  const signOutCurrent = async () => {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
    if (signOutError) throw signOutError;
  };

  const closeEditor = () => {
    setSelectedGame(null);
    void loadGames(session?.user.id ?? "").catch((cause: unknown) =>
      setError(getErrorMessage(cause, "Не удалось обновить игры.")),
    );
  };

  if (!supabase) {
    return withI18n(
      <main className="setup-page">
        <div className="setup-card">
          <div className="brand-mark">G</div>
          <p className="eyebrow">GAMEWORLD · ПЕРВЫЙ ЗАПУСК</p>
          <h1>Подключите Supabase</h1>
          <p>
            Для реальной авторизации и хранения игр укажите адрес проекта и публичный anon key в
            файле <code>.env</code>. Секретный service-role key во frontend добавлять нельзя.
          </p>
          <code className="env-sample">VITE_SUPABASE_URL=…{"\n"}VITE_SUPABASE_ANON_KEY=…</code>
          <p className="muted">Шаблон переменных находится в .env.example.</p>
        </div>
      </main>
    );
  }
  if (loading) return withI18n(<div className="full-loading">{i18n.t("loading")}</div>);
  if (!session) {
    let initialEmail = "";
    try {
      initialEmail = sessionStorage.getItem("gameverse.next-account-email") ?? "";
    } catch {
      initialEmail = "";
    }
    return withI18n(<AuthPage error={error} onError={setError} initialEmail={initialEmail} preference={languagePreference} onLanguageChange={changeLanguagePreference} />);
  }
  if (profileLoading) return withI18n(<div className="full-loading">{i18n.t("loading")}</div>);
  if (!profile) {
    return withI18n(
      <main className="full-loading" role="alert">
        <p>{error || "Не удалось подтвердить роль аккаунта."}</p>
        <button className="button secondary" onClick={() => void signOutCurrent()}>Выйти</button>
      </main>,
    );
  }

  return withI18n(
    <div className="app-shell">
      <header className="topbar">
        <button className="brand-button" onClick={() => { setSelectedGame(null); setPage("discover"); }}>
          <span className="brand-mark small">G</span>
          <span>GAMEWORLD</span>
        </button>
        <AccountSwitcher
          accounts={savedAccounts}
          currentUserId={session.user.id}
          displayName={profile?.display_name ?? (profile?.username ? `@${profile.username}` : session.user.email ?? "GameWorld")}
          onAdd={addAccount}
          onSwitch={(email) => void switchAccount(email)}
          onRemove={removeSavedAccount}
          onSignOut={() => void signOutCurrent().catch((cause: unknown) => setError(getErrorMessage(cause, "Не удалось выйти.")))}
        />
      </header>

      <div className="platform-layout">
        <nav className="platform-sidebar" aria-label="GameWorld navigation">
          <NavButton active={page === "discover"} onClick={() => { setPage("discover"); setSelectedGame(null); }}>⌂ <span>{i18n.t("nav.discover")}</span></NavButton>
          <NavButton active={page === "create"} onClick={() => { setPage("create"); setSelectedGame(null); }}>＋ <span>{i18n.t("nav.create")}</span></NavButton>
          <NavButton active={page === "ai"} onClick={() => { setPage("ai"); setSelectedGame(null); }}>✧ <span>AI Studio</span></NavButton>
          <NavButton active={page === "profile"} onClick={() => { setPage("profile"); setSelectedGame(null); }}>◉ <span>{i18n.t("nav.profile")}</span></NavButton>
          <NavButton active={page === "settings"} onClick={() => { setPage("settings"); setSelectedGame(null); }}>⚙ <span>{i18n.t("nav.settings")}</span></NavButton>
          {(profile?.role === "OWNER" || profile?.role === "ADMIN") && (
            <NavButton active={page === "admin"} onClick={() => { setPage("admin"); setSelectedGame(null); }}>▣ <span>{i18n.t(profile.role === "OWNER" ? "nav.owner" : "nav.admin")}</span></NavButton>
          )}
        </nav>
        <main className="content">
          {error && <div className="alert" role="alert">{error}<button onClick={() => setError("")}>×</button></div>}
          {selectedGame ? (
            selectedGame.owner_id === session.user.id
              ? <GameEditor game={selectedGame} userId={session.user.id} onBack={closeEditor} onError={setError} />
              : <GamePlayer game={selectedGame} userId={session.user.id} onBack={closeEditor} />
          ) : page === "create" ? (
            <CreateGame
              userId={session.user.id}
              onCreated={(game) => setSelectedGame(game)}
              onError={setError}
            />
          ) : page === "ai" ? (
            <AiGamePanel
              userId={session.user.id}
              initialMode="3d"
              onGenerated={(game) => {
                setSelectedGame(game);
                setPage("discover");
                void loadGames(session.user.id).catch((cause: unknown) =>
                  setError(getErrorMessage(cause, "Игра создана, но список игр не обновился.")),
                );
              }}
              onError={setError}
            />
          ) : page === "profile" ? (
            <ProfilePage
              profile={profile}
              email={session.user.email ?? ""}
              achievements={achievements}
              onProfile={setProfile}
              onError={setError}
            />
          ) : page === "admin" ? (
            <AdminPage role={profile.role} onError={setError} />
          ) : page === "settings" ? (
            <SettingsPage
              preference={languagePreference}
              session={session}
              accounts={savedAccounts}
              onLanguageChange={changeLanguagePreference}
              onSignOutCurrent={signOutCurrent}
              onSignOutOthers={signOutOthers}
              onAddAccount={addAccount}
              onSwitchAccount={(email) => void switchAccount(email)}
              onRemoveAccount={removeSavedAccount}
            />
          ) : (
            <DiscoverPage games={games} userId={session.user.id} onOpen={setSelectedGame} onCreate={() => setPage("create")} />
          )}
        </main>
      </div>
    </div>
  );
}

function NavButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return <button className={`nav-button${active ? " active" : ""}`} onClick={onClick}>{children}</button>;
}

function AccountSwitcher({
  accounts, currentUserId, displayName, onAdd, onSwitch, onRemove, onSignOut,
}: {
  accounts: SavedAccount[];
  currentUserId: string;
  displayName: string;
  onAdd: () => void;
  onSwitch: (email: string) => void;
  onRemove: (id: string) => void;
  onSignOut: () => void;
}) {
  const { t } = useI18n();
  return <details className="account-switcher">
    <summary className="account-summary">
      <span className="user-avatar">{displayName[0]?.toUpperCase() ?? "U"}</span>
      <span className="account-name">{displayName}</span>
      <span className="account-chevron">⌄</span>
    </summary>
    <div className="account-menu">
      <p className="account-menu-heading">{t("accounts.current")}</p>
      {accounts.map((account) => <div className={`saved-account${account.id === currentUserId ? " current" : ""}`} key={account.id}>
        <button disabled={account.id === currentUserId} onClick={() => onSwitch(account.email)}>
          <span className="saved-account-avatar">{account.displayName[0]?.toUpperCase() ?? "U"}</span>
          <span><b>{account.displayName}</b><small>{account.email}</small></span>
          {account.id === currentUserId && <small className="current-pill">{t("settings.current")}</small>}
        </button>
        {account.id !== currentUserId && <button className="remove-account" title={t("accounts.remove")} aria-label={t("accounts.remove")} onClick={() => onRemove(account.id)}>×</button>}
      </div>)}
      {!accounts.some((account) => account.id !== currentUserId) && <p className="muted account-empty">{t("accounts.noSaved")}</p>}
      <button className="account-menu-action" onClick={onAdd}>＋ {t("accounts.add")}</button>
      <button className="account-menu-action signout-action" onClick={onSignOut}>{t("nav.signOut")}</button>
    </div>
  </details>;
}

function getDeviceDescription(): string {
  if (typeof navigator === "undefined") return "Browser session";
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const device = /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Unknown device";
  return `${browser} · ${device}`;
}

function SettingsPage({
  preference, session, accounts, onLanguageChange, onSignOutCurrent, onSignOutOthers, onAddAccount, onSwitchAccount, onRemoveAccount,
}: {
  preference: LanguagePreference;
  session: Session;
  accounts: SavedAccount[];
  onLanguageChange: (value: LanguagePreference) => Promise<void>;
  onSignOutCurrent: () => Promise<void>;
  onSignOutOthers: () => Promise<void>;
  onAddAccount: () => void;
  onSwitchAccount: (email: string) => void;
  onRemoveAccount: (id: string) => void;
}) {
  const { language, t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState("");
  const formatDate = (value: string | number | undefined) => {
    if (!value) return "—";
    const date = typeof value === "number" ? new Date(value * 1000) : new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(date);
  };
  const updateLanguage = async (value: string) => {
    if (!isLanguagePreference(value)) return;
    setBusy(true);
    setMessage("");
    setFailure("");
    try {
      await onLanguageChange(value);
      setMessage(t("settings.saved"));
    } catch (cause) {
      setFailure(getErrorMessage(cause, "Unable to save language preference."));
    } finally {
      setBusy(false);
    }
  };
  const performSessionAction = async (action: () => Promise<void>, confirmMessage?: string) => {
    if (confirmMessage && !window.confirm(confirmMessage)) return;
    setBusy(true);
    setMessage("");
    setFailure("");
    try {
      await action();
    } catch (cause) {
      setFailure(getErrorMessage(cause, "Unable to update session."));
    } finally {
      setBusy(false);
    }
  };
  return <section className="settings-page">
    <p className="eyebrow">GAMEWORLD · CONTROL DECK</p>
    <h1>{t("settings.title")}</h1>
    {message && <p className="settings-feedback" role="status">{message}</p>}
    {failure && <p className="form-error" role="alert">{failure}</p>}
    <section className="panel settings-panel">
      <div className="settings-section-heading"><span className="settings-icon">◉</span><div><h2>{t("settings.language")}</h2><p className="muted">{preference === "auto" ? t("settings.auto") : languageLabels[preference]}</p></div></div>
      <label className="language-select">{t("settings.language")}
        <select value={preference} disabled={busy} onChange={(event) => void updateLanguage(event.target.value)}>
          <option value="auto">{t("settings.auto")}</option>
          {supportedLanguages.map((code) => <option value={code} key={code}>{languageLabels[code]}</option>)}
        </select>
      </label>
    </section>
    <p className="eyebrow settings-security-label">{t("settings.security")}</p>
    <section className="panel settings-panel">
      <div className="settings-section-heading"><span className="settings-icon">⌁</span><div><h2>{t("settings.sessions")}</h2><p className="muted">{session.user.email}</p></div><span className="current-pill">{t("settings.current")}</span></div>
      <div className="session-card">
        <span className="session-device-icon">▣</span>
        <div className="session-details">
          <b>{t("settings.device")} · {getDeviceDescription()}</b>
          <small>{t("settings.lastSignIn")}: {formatDate(session.user.last_sign_in_at)}</small>
          <small>{t("settings.expires")}: {formatDate(session.expires_at)}</small>
        </div>
        <span className="session-live">● ACTIVE</span>
      </div>
      <p className="settings-limitation">{t("settings.limitations")}</p>
      <div className="settings-actions">
        <button className="button secondary" disabled={busy} onClick={() => void performSessionAction(onSignOutCurrent)}>{t("settings.endCurrent")}</button>
        <button className="button secondary" disabled={busy} onClick={() => void performSessionAction(onSignOutOthers, `${t("settings.endOthers")}?`)}>{t("settings.endOthers")}</button>
      </div>
    </section>
    <section className="panel settings-panel account-management">
      <div className="settings-section-heading"><span className="settings-icon">◎</span><div><h2>{t("accounts.title")}</h2></div></div>
      <AccountList accounts={accounts} currentUserId={session.user.id} onAdd={onAddAccount} onSwitch={onSwitchAccount} onRemove={onRemoveAccount} />
    </section>
  </section>;
}

function AccountList({
  accounts, currentUserId, onAdd, onSwitch, onRemove,
}: {
  accounts: SavedAccount[];
  currentUserId: string;
  onAdd: () => void;
  onSwitch: (email: string) => void;
  onRemove: (id: string) => void;
}) {
  const { t } = useI18n();
  return <div className="account-list">
    {accounts.map((account) => <div className="saved-account" key={account.id}>
      <button disabled={account.id === currentUserId} onClick={() => onSwitch(account.email)}>
        <span className="saved-account-avatar">{account.displayName[0]?.toUpperCase() ?? "U"}</span>
        <span><b>{account.displayName}</b><small>{account.email}</small></span>
        {account.id === currentUserId ? <small className="current-pill">{t("settings.current")}</small> : <small>{t("accounts.switch")}</small>}
      </button>
      {account.id !== currentUserId && <button className="remove-account" title={t("accounts.remove")} aria-label={t("accounts.remove")} onClick={() => onRemove(account.id)}>×</button>}
    </div>)}
    <button className="button secondary account-add-button" onClick={onAdd}>＋ {t("accounts.add")}</button>
  </div>;
}

function AuthPage({ error, onError, initialEmail, preference, onLanguageChange }: {
  error: string;
  onError: (message: string) => void;
  initialEmail: string;
  preference: LanguagePreference;
  onLanguageChange: (value: LanguagePreference) => Promise<void>;
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    onError("");
    setNotice("");
    try {
      if (mode === "signup") {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              username: displayName.trim(),
              display_name: displayName.trim(),
            },
          },
        });
        if (signUpError) throw signUpError;
        if (!data.session) {
          setNotice(t("auth.confirmEmail"));
        } else {
          try {
            sessionStorage.removeItem("gameverse.next-account-email");
          } catch {
            // Session storage is optional; credentials are never stored there.
          }
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) throw signInError;
        try {
          sessionStorage.removeItem("gameverse.next-account-email");
        } catch {
          // Session storage is optional; credentials are never stored there.
        }
      }
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "Ошибка авторизации.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-art">
        <div className="brand-mark">G</div>
        <p className="eyebrow">{t("auth.tagline")}</p>
        <h1>{t("auth.tagline")}</h1>
        <p>{t("auth.subtitle")}</p>
        <div className="orbit orbit-one" /><div className="orbit orbit-two" />
      </section>
      <section className="auth-form-wrap">
        <form className="auth-card" onSubmit={(event) => void submit(event)}>
          <label className="auth-language-select">{t("settings.language")}
            <select value={preference} onChange={(event) => {
              if (isLanguagePreference(event.target.value)) void onLanguageChange(event.target.value).catch((cause: unknown) => onError(getErrorMessage(cause, "Unable to save language.")));
            }}>
              <option value="auto">{t("settings.auto")}</option>
              {supportedLanguages.map((code) => <option value={code} key={code}>{languageLabels[code]}</option>)}
            </select>
          </label>
          <p className="eyebrow">{mode === "signin" ? t("auth.welcome") : t("auth.signUp")}</p>
          <h2>{mode === "signin" ? t("auth.signIn") : t("auth.createAccount")}</h2>
          {mode === "signup" && (
            <label>{t("auth.displayName")}<input required minLength={3} maxLength={20} pattern="[A-Za-z0-9_-]{3,20}" title="3–20 characters: Latin letters, digits, _ and -" value={displayName} onChange={(event) => setDisplayName(event.target.value)} autoComplete="username" /></label>
          )}
          <label>{t("auth.email")}<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" /></label>
          <label>{t("auth.password")}<input required minLength={8} type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === "signin" ? "current-password" : "new-password"} /></label>
          {error && <p className="form-error" role="alert">{error}</p>}
          {notice && <p className="form-success" role="status">{notice}</p>}
          <button className="button primary wide" disabled={busy}>{busy ? t("auth.wait") : mode === "signin" ? t("auth.signIn") : t("auth.createAccount")}</button>
          <p className="switch-auth">
            {mode === "signin" ? t("auth.noAccount") : t("auth.haveAccount")}{" "}
            <button type="button" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setNotice(""); onError(""); }}>
              {mode === "signin" ? t("auth.createAccount") : t("auth.signIn")}
            </button>
          </p>
        </form>
      </section>
    </main>
  );
}

function DiscoverPage({ games, userId, onOpen, onCreate }: { games: Game[]; userId: string; onOpen: (game: Game) => void; onCreate: () => void }) {
  const { t } = useI18n();
  return (
    <>
      <section className="hero">
        <div>
          <p className="eyebrow">{t("discover.eyebrow")}</p>
          <h1>{t("discover.title")}</h1>
          <p>{t("discover.subtitle")}</p>
          <button className="button primary" onClick={onCreate}>{t("discover.create")}</button>
        </div>
        <div className="hero-shape"><div className="shape-cube" /><div className="shape-sphere" /></div>
      </section>
      <section className="section-heading">
        <div><p className="eyebrow">{t("discover.community")}</p><h2>{t("discover.openWorlds")}</h2></div>
        <span className="muted">{games.length}</span>
      </section>
      {games.length ? (
        <div className="game-grid">
          {games.map((game) => <button className="game-card" key={game.id} onClick={() => onOpen(game)}>
            <div className="game-cover" style={game.cover_url ? { backgroundImage: `linear-gradient(180deg,transparent,#11131a),url("${game.cover_url}")` } : undefined}>
              <span className="play-mark">▶</span>
            </div>
            <div className="game-card-info">
              <div className="game-card-title"><h3>{game.title}</h3>{!game.published && <span className="role-badge">Draft</span>}</div>
              <p>{game.description || "Автор пока ничего не рассказал об этой игре."}</p>
              {game.owner_id === userId && <small className="game-owner-label">ТВОЯ ИГРА</small>}
            </div>
          </button>)}
        </div>
      ) : (
        <div className="empty-state"><div className="empty-icon">◇</div><h3>{t("discover.emptyTitle")}</h3><p>{t("discover.emptySubtitle")}</p><button className="button secondary" onClick={onCreate}>{t("discover.firstWorld")}</button></div>
      )}
    </>
  );
}

function CreateGame({ userId, onCreated, onError }: { userId: string; onCreated: (game: Game) => void; onError: (message: string) => void }) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [mode, setMode] = useState<GameMode>("3d");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.from("games").insert({
        owner_id: userId,
        title: title.trim(),
        description: description.trim(),
        scene_data: {
          mode,
          objects: [],
          script_language: "lua",
          script_code: starterScript(mode, "lua"),
        },
        visibility: "private",
        published: false,
      }).select("id,owner_id,title,description,scene_data,cover_url,visibility,published,created_at").single();
      if (error) throw error;
      onCreated(data as Game);
    } catch (cause) {
      onError(getErrorMessage(cause, "Не удалось создать игру."));
    } finally {
      setBusy(false);
    }
  };

  return <section className="form-page">
    <p className="eyebrow">СТУДИЯ СОЗДАТЕЛЯ</p><h1>Новый игровой мир</h1>
    <p className="muted">Выбери 2D или 3D. Сцену можно собирать блоками или скриптами на Lua, Python и JavaScript.</p>
    <form className="panel form-panel" onSubmit={(event) => void submit(event)}>
      <label>Название<input required minLength={2} maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Например, Лунная долина" /></label>
      <label>Описание<textarea maxLength={500} rows={4} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Расскажи игрокам, что их ждёт…" /></label>
      <label>Тип игры<select value={mode} onChange={(event) => { if (isGameMode(event.target.value)) setMode(event.target.value); }}><option value="2d">2D</option><option value="3d">3D</option></select></label>
      <button className="button primary" disabled={busy}>{busy ? "Создаём…" : "Создать и открыть редактор"}</button>
    </form>
  </section>;
}

interface AiHistoryEntry {
  action: AiGameAction;
  prompt: string;
  title: string;
  createdAt: string;
}

function AiGamePanel({
  userId, game, initialMode = "3d", onGenerated, onError, onBusyChange,
}: {
  userId: string;
  game?: Game;
  initialMode?: GameMode;
  onGenerated: (savedGame: Game) => void;
  onError: (message: string) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const historyKey = `gameverse.ai-history:${userId}`;
  const [prompt, setPrompt] = useState("");
  const [mode, setMode] = useState<GameMode>(game?.scene_data.mode ?? initialMode);
  const [genre, setGenre] = useState("Adventure");
  const [style, setStyle] = useState("Stylized");
  const [difficulty, setDifficulty] = useState("Normal");
  const [busyAction, setBusyAction] = useState<AiGameAction | null>(null);
  const [status, setStatus] = useState("");
  const [historyWarning, setHistoryWarning] = useState("");
  const [history, setHistory] = useState<AiHistoryEntry[]>(() => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(historyKey) ?? "[]");
      return Array.isArray(value) ? value.filter((entry): entry is AiHistoryEntry =>
        Boolean(entry) && typeof entry === "object"
        && (entry.action === "create" || entry.action === "improve" || entry.action === "fix")
        && typeof entry.prompt === "string" && typeof entry.title === "string"
        && typeof entry.createdAt === "string").slice(0, 8) : [];
    } catch {
      return [];
    }
  });

  const generate = async (action: AiGameAction) => {
    if (busyAction) return;
    setBusyAction(action);
    onBusyChange?.(true);
    setStatus("Отправляем запрос серверу и создаём сцену…");
    try {
      const savedGame = await generateGameWithAi({
        action,
        prompt: prompt.trim(),
        mode: game?.scene_data.mode ?? mode,
        ...(game ? { gameId: game.id } : {}),
        genre,
        style,
        difficulty,
      });
      const nextHistory = [{
        action,
        prompt: prompt.trim(),
        title: savedGame.title,
        createdAt: new Date().toISOString(),
      }, ...history].slice(0, 8);
      setHistory(nextHistory);
      try {
        localStorage.setItem(historyKey, JSON.stringify(nextHistory));
        setHistoryWarning("");
      } catch {
        setHistoryWarning("Не удалось сохранить историю запросов на этом устройстве.");
      }
      setStatus(`Проект «${savedGame.title}» сохранён · ${savedGame.scene_data.objects?.length ?? 0} объектов.`);
      onGenerated(savedGame);
    } catch (cause) {
      setStatus("");
      onError(getErrorMessage(cause, "AI не смог создать проект. Проверьте подключение и повторите запрос."));
    } finally {
      setBusyAction(null);
      onBusyChange?.(false);
    }
  };

  return <section className={`ai-game-page${game ? " ai-game-page-embedded" : ""}`}>
    {!game && <><p className="eyebrow">GAMEWORLD · AI STUDIO</p><h1>Создайте игровой мир</h1>
      <p className="muted">Опишите сцену словами. Серверный AI создаст и сохранит проект в формате GameWorld Studio, затем откроет его в редакторе.</p></>}
    {game && <div className="section-heading"><div><p className="eyebrow">AI · ТЕКУЩИЙ ПРОЕКТ</p><h2>{game.title}</h2></div></div>}
    <div className="panel ai-game-panel">
      <label>Описание игры или изменения
        <textarea required minLength={8} maxLength={4000} rows={7} value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder={game
            ? "Например: расширь площадь города, сохрани старые здания и добавь парк у центральной дороги."
            : "Например: создай 3D-город с дорогами, домами, магазинами, точками появления и ярким вечерним освещением."} />
      </label>
      <div className="ai-options">
        <label>Жанр<select value={genre} onChange={(event) => setGenre(event.target.value)}>
          {["Adventure","Obby","Simulation","Horror","Roleplay","PvP","Fantasy","Puzzle","Racing","Other"].map((item) => <option key={item}>{item}</option>)}
        </select></label>
        <label>Стиль<select value={style} onChange={(event) => setStyle(event.target.value)}>
          {["Stylized","Low-poly","Cartoon","Cozy","Sci-fi","Fantasy","Dark","Realistic"].map((item) => <option key={item}>{item}</option>)}
        </select></label>
        <label>Сложность<select value={difficulty} onChange={(event) => setDifficulty(event.target.value)}>
          {["Easy","Normal","Hard","Expert"].map((item) => <option key={item}>{item}</option>)}
        </select></label>
        {!game && <label>Режим<select value={mode} onChange={(event) => {
          if (isGameMode(event.target.value)) setMode(event.target.value);
        }}><option value="3d">3D</option><option value="2d">2D</option></select></label>}
      </div>
      <div className="ai-actions">
        {!game
          ? <button className="button primary" disabled={Boolean(busyAction) || prompt.trim().length < 8}
              onClick={() => void generate("create")}>{busyAction === "create" ? "Создаём игру…" : "Создать игру"}</button>
          : <>
            <button className="button primary" disabled={Boolean(busyAction) || prompt.trim().length < 8}
              onClick={() => void generate("improve")}>{busyAction === "improve" ? "Улучшаем…" : "Улучшить игру"}</button>
            <button className="button secondary" disabled={Boolean(busyAction) || prompt.trim().length < 8}
              onClick={() => void generate("fix")}>{busyAction === "fix" ? "Исправляем…" : "Исправить ошибки"}</button>
          </>}
        {busyAction && <span className="ai-progress" role="status" aria-live="polite">{status}</span>}
      </div>
      {status && !busyAction && <p className="form-success" role="status">{status}</p>}
      {historyWarning && <p className="form-error" role="alert">{historyWarning}</p>}
    </div>
    {history.length > 0 && <section className="ai-history">
      <div className="section-heading"><div><p className="eyebrow">ЭТОТ АККАУНТ</p><h2>История запросов</h2></div></div>
      {history.map((entry, index) => <button className="ai-history-row" key={`${entry.createdAt}-${index}`}
        onClick={() => setPrompt(entry.prompt)}>
        <span><b>{entry.title}</b><small>{entry.action} · {new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(entry.createdAt))}</small></span>
        <span>{entry.prompt}</span>
      </button>)}
    </section>}
  </section>;
}

function GameEditor({ game, userId, onBack, onError }: { game: Game; userId: string; onBack: () => void; onError: (message: string) => void }) {
  const mode = game.scene_data.mode ?? "3d";
  const initialLanguage = game.scene_data.script_language ?? "lua";
  const initialScript = initialLanguage === "blocks"
    ? game.scene_data.script_code ?? ""
    : game.scene_data.scripts?.[initialLanguage] ?? game.scene_data.script_code ?? starterScript(mode, initialLanguage);
  const [objects, setObjects] = useState<SceneObject[]>(() => {
    const stored = game.scene_data?.objects;
    return Array.isArray(stored) ? stored.map((item, index) => normalizeObject(item, index)) : defaultScene.objects;
  });
  const [groups, setGroups] = useState<SceneGroup[]>(() => game.scene_data.groups ?? []);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [transformMode, setTransformMode] = useState<"translate" | "rotate" | "scale">("translate");
  const [leftTab, setLeftTab] = useState<"toolbox" | "explorer">("toolbox");
  const [bottomTab, setBottomTab] = useState<"output" | "console" | "script" | "ai">("script");
  const [toolboxQuery, setToolboxQuery] = useState("");
  const [toolboxCategory, setToolboxCategory] = useState<ToolboxCategory | "All">("All");
  const [toolboxModels, setToolboxModels] = useState<ToolboxModel[]>(() => game.scene_data.toolbox_models ?? starterToolboxModels());
  const [past, setPast] = useState<SceneSnapshot[]>([]);
  const [future, setFuture] = useState<SceneSnapshot[]>([]);
  const [language, setLanguage] = useState<ScriptLanguage>(initialLanguage);
  const [script, setScript] = useState(initialScript);
  const [scripts, setScripts] = useState(() => {
    const stored = game.scene_data.scripts ?? {};
    return initialLanguage === "blocks" ? stored : { ...stored, [initialLanguage]: initialScript };
  });
  const [blockWorkspace, setBlockWorkspace] = useState(game.scene_data.block_workspace);
  const blockWorkspaceStateRef = useRef(game.scene_data.block_workspace);
  const blockWorkspaceRef = useRef<Blockly.WorkspaceSvg | null>(null);
  const blockHostRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [scriptError, setScriptError] = useState("");
  const [scriptOutput, setScriptOutput] = useState<ScriptOutput[]>([]);
  const scriptControllerRef = useRef<AbortController | null>(null);
  const [background, setBackground] = useState("#171922");
  const [coverUrl, setCoverUrl] = useState(game.cover_url);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => () => scriptControllerRef.current?.abort(), []);

  useEffect(() => {
    if (language !== "blocks" || !blockHostRef.current) return;
    registerGameBlocks();
    const blockTypes = mode === "2d" ? ["game_rect", "game_circle"] : ["game_box", "game_sphere"];
    const workspace = Blockly.inject(blockHostRef.current, {
      toolbox: {
        kind: "categoryToolbox",
        contents: [
          { kind: "category", name: "Events", colour: "#f5a623", contents: [{ kind: "block", type: "game_event_start" }] },
          { kind: "category", name: "Movement", colour: "#5b67a9", contents: [{ kind: "block", type: "game_move" }] },
          { kind: "category", name: "Variables", colour: "#a55b80", contents: [{ kind: "block", type: "game_variable" }] },
          { kind: "category", name: "Conditions", colour: "#5b80a5", contents: [{ kind: "block", type: "game_condition" }] },
          { kind: "category", name: "Loops", colour: "#5ba55b", contents: [{ kind: "block", type: "game_loop" }] },
          { kind: "category", name: "Math", colour: "#745ba5", contents: [{ kind: "block", type: "game_math" }] },
          { kind: "category", name: "Objects", colour: "#4c97ff", contents: blockTypes.map((type) => ({ kind: "block", type })).concat([{ kind: "block", type: "game_find" }]) },
          { kind: "category", name: "Player", colour: "#ff6680", contents: [{ kind: "block", type: "game_player" }] },
          { kind: "category", name: "Physics", colour: "#9966cc", contents: [{ kind: "block", type: "game_physics" }] },
          { kind: "category", name: "Sounds", colour: "#d65db1", contents: [{ kind: "block", type: "game_sound" }] },
        ],
      },
    });
    const savedState = blockWorkspaceStateRef.current;
    if (savedState) {
      Blockly.serialization.workspaces.load(JSON.parse(JSON.stringify(savedState)), workspace);
    } else {
      const block = workspace.newBlock(blockTypes[0]);
      block.initSvg();
      block.render();
    }
    blockWorkspaceRef.current = workspace;
    const updateWorkspaceState = () => {
      const state = Blockly.serialization.workspaces.save(workspace);
      const code = javascriptGenerator.workspaceToCode(workspace);
      blockWorkspaceStateRef.current = state;
      setBlockWorkspace(state);
      setScript(code);
      setScripts((previous) => ({ ...previous, javascript: code }));
    };
    workspace.addChangeListener(updateWorkspaceState);
    updateWorkspaceState();
    return () => {
      workspace.dispose();
      if (blockWorkspaceRef.current === workspace) blockWorkspaceRef.current = null;
    };
  }, [language, mode]);

  useEffect(() => {
    if (!initialScript.trim() || objects.length > 0) return;
    let active = true;
    const runtimeLanguage = initialLanguage === "blocks" ? "javascript" : initialLanguage;
    void runGameScript(initialScript, runtimeLanguage, mode)
      .then((result) => {
        if (!active) return;
        setObjects(result.objects.map(normalizeObject));
        setBackground(result.background);
      })
      .catch((cause: unknown) => {
        if (active) setScriptError(getErrorMessage(cause, "Не удалось выполнить скрипт."));
      });
    return () => { active = false; };
  }, [game.id, initialLanguage, initialScript, mode, objects.length]);

  const addObject = (type: SceneObject["type"]) => {
    commitScene();
    const item = normalizeObject({
      type,
      position: [((objects.length % 4) - 1.5) * 1.5, type === "plane" ? 0.02 : 0.75, Math.floor(objects.length / 4) * 1.5],
      color: type === "spawn" ? "#30dca1" : type === "box" ? "#7c5cff" : "#31d6a0",
    }, objects.length);
    setObjects((items) => [...items, item]);
    setSelectedIds([item.id!]);
  };

  const currentCode = () => language === "blocks" && blockWorkspaceRef.current
    ? javascriptGenerator.workspaceToCode(blockWorkspaceRef.current)
    : script;

  const commitScene = () => {
    setPast((items) => [...items.slice(-49), { objects: objects.map(cloneObject), groups: groups.map((group) => ({ ...group, objectIds: [...group.objectIds] })) }]);
    setFuture([]);
  };

  const undo = () => {
    if (!past.length) return;
    const previous = past[past.length - 1];
    setFuture((items) => [{ objects: objects.map(cloneObject), groups: groups.map((group) => ({ ...group, objectIds: [...group.objectIds] })) }, ...items]);
    setPast((items) => items.slice(0, -1));
    setObjects(previous.objects);
    setGroups(previous.groups);
    setSelectedIds([]);
  };

  const redo = () => {
    if (!future.length) return;
    const next = future[0];
    setPast((items) => [...items, { objects: objects.map(cloneObject), groups: groups.map((group) => ({ ...group, objectIds: [...group.objectIds] })) }]);
    setFuture((items) => items.slice(1));
    setObjects(next.objects);
    setGroups(next.groups);
    setSelectedIds([]);
  };

  const deleteSelected = () => {
    if (!selectedIds.length) return;
    commitScene();
    setObjects((items) => items.filter((item) => !item.id || !selectedIds.includes(item.id)));
    setGroups((items) => items.map((group) => ({ ...group, objectIds: group.objectIds.filter((id) => !selectedIds.includes(id)) })));
    setSelectedIds([]);
  };

  const duplicateSelected = () => {
    if (!selectedIds.length) return;
    commitScene();
    const selected = objects.filter((item) => item.id && selectedIds.includes(item.id));
    const copies = selected.map((item, index) => normalizeObject({
      ...item,
      id: undefined,
      name: `${item.name ?? item.type} Copy`,
      position: [item.position[0] + 1.5, item.position[1], item.position[2] + (index % 2 ? 1.5 : 0)],
    }, objects.length + index));
    setObjects((items) => [...items, ...copies]);
    setSelectedIds(copies.map((item) => item.id!));
  };

  const updateSelected = (patch: Partial<SceneObject>) => {
    if (!selectedIds.length) return;
    setObjects((items) => items.map((item) => item.id && selectedIds.includes(item.id) ? { ...item, ...patch } : item));
  };

  const groupSelected = () => {
    if (selectedIds.length < 1) return;
    commitScene();
    const id = `group-${crypto.randomUUID()}`;
    setGroups((items) => [...items, { id, name: `Model ${items.length + 1}`, objectIds: [...selectedIds] }]);
  };

  const ungroupSelected = () => {
    const matching = groups.filter((group) => selectedIds.includes(group.id));
    if (!matching.length) return;
    commitScene();
    setGroups((items) => items.filter((group) => !matching.some((match) => match.id === group.id)));
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("input, textarea, select, [contenteditable='true'], .blockly-host, .code-editor")) return;
      if (target instanceof Element && target.closest(".scene-viewport") && ["w", "a", "s", "d"].includes(event.key.toLowerCase())) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault(); undo();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
        event.preventDefault(); redo();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d") {
        event.preventDefault(); duplicateSelected();
      } else if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "g") {
        event.preventDefault(); ungroupSelected();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "g") {
        event.preventDefault(); groupSelected();
      } else if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault(); deleteSelected();
      } else if (event.key.toLowerCase() === "w") {
        setTransformMode("translate");
      } else if (event.key.toLowerCase() === "e") {
        setTransformMode("rotate");
      } else if (event.key.toLowerCase() === "r") {
        setTransformMode("scale");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const runScript = async () => {
    const controller = new AbortController();
    scriptControllerRef.current?.abort();
    scriptControllerRef.current = controller;
    setRunning(true);
    setScriptError("");
    setScriptOutput([]);
    const startedAt = performance.now();
    try {
      const code = currentCode();
      const runtimeLanguage = language === "blocks" ? "javascript" : language;
      const result = await runGameScript(code, runtimeLanguage, mode, controller.signal);
      setScript(code);
      if (language === "blocks") setScripts((previous) => ({ ...previous, javascript: code }));
      setObjects(result.objects.map(normalizeObject));
      setBackground(result.background);
      setScriptOutput([
        ...result.output,
        { level: "info", text: `Finished in ${(performance.now() - startedAt).toFixed(1)} ms` },
      ]);
    } catch (cause) {
      if (cause instanceof GameScriptExecutionError) {
        setScriptError(`${cause.lineNumber ? `Line ${cause.lineNumber}: ` : ""}${cause.message}`);
        setScriptOutput([
          ...cause.output,
          { level: "error", text: cause.message, line: cause.lineNumber },
        ]);
      } else if (cause instanceof DOMException && cause.name === "AbortError") {
        setScriptOutput([{ level: "warn", text: "Script stopped by user." }]);
      } else {
        const message = getErrorMessage(cause, "Не удалось выполнить скрипт.");
        setScriptError(message);
        setScriptOutput([{ level: "error", text: message }]);
      }
    } finally {
      if (scriptControllerRef.current === controller) {
        scriptControllerRef.current = null;
        setRunning(false);
      }
    }
  };

  const save = async (publish: boolean) => {
    if (!supabase) return;
    setBusy(true);
    try {
      const code = currentCode();
      const savedScripts = language === "blocks"
        ? { ...scripts, javascript: code }
        : { ...scripts, [language]: code };
      const sceneData: Game["scene_data"] = {
        ...game.scene_data,
        mode,
        objects,
        groups,
        toolbox_models: toolboxModels,
        background,
        script_language: language,
        script_code: code,
        scripts: savedScripts,
        block_workspace: blockWorkspaceStateRef.current ?? blockWorkspace,
      };
      const { error } = await supabase.from("games").update({
        scene_data: sceneData,
        published: publish || game.published,
        visibility: publish ? "public" : game.visibility,
        cover_url: coverUrl,
      }).eq("id", game.id).eq("owner_id", userId).select("id").single();
      if (error) throw error;
      game.scene_data = sceneData;
      game.published = publish || game.published;
      game.visibility = publish ? "public" : game.visibility;
      game.cover_url = coverUrl;
      setScriptError("");
    } catch (cause) {
      onError(getErrorMessage(cause, "Не удалось сохранить игру."));
    } finally {
      setBusy(false);
    }
  };

  const applyAiProject = (savedGame: Game) => {
    commitScene();
    game.title = savedGame.title;
    game.description = savedGame.description;
    game.scene_data = savedGame.scene_data;
    setObjects((savedGame.scene_data.objects ?? []).map(normalizeObject));
    setGroups(savedGame.scene_data.groups ?? []);
    setToolboxModels(savedGame.scene_data.toolbox_models ?? starterToolboxModels());
    setBackground(savedGame.scene_data.background ?? "#171922");
    const nextLanguage = savedGame.scene_data.script_language ?? "javascript";
    if (isScriptLanguage(nextLanguage)) setLanguage(nextLanguage);
    const nextScript = savedGame.scene_data.script_code ?? "";
    setScript(nextScript);
    setScripts(savedGame.scene_data.scripts ?? { javascript: nextScript });
    blockWorkspaceStateRef.current = savedGame.scene_data.block_workspace;
    setBlockWorkspace(savedGame.scene_data.block_workspace);
    setSelectedIds([]);
    setScriptError("");
    setScriptOutput([{ level: "info", text: "AI project changes were saved to Supabase and loaded into Studio." }]);
  };

  useEffect(() => {
    if (!supabase || aiBusy) return;
    const timer = window.setTimeout(() => { void save(false); }, 15_000);
    return () => window.clearTimeout(timer);
  }, [objects, groups, toolboxModels, background, language, script, scripts, blockWorkspace, aiBusy]);

  const insertToolboxModel = (model: ToolboxModel) => {
    commitScene();
    const inserts = model.objects.map((item, index) => normalizeObject({
      ...item,
      id: undefined,
      name: `${item.name ?? item.type} (${model.name})`,
      position: [item.position[0] + 2, item.position[1], item.position[2] + index * 0.1],
    }, objects.length + index));
    setObjects((items) => [...items, ...inserts]);
    setToolboxModels((items) => items.map((entry) => entry.id === model.id ? { ...entry, uses: entry.uses + 1 } : entry));
  };

  const publishModel = async () => {
    if (!supabase) return;
    const sourceObjects = selectedIds.length
      ? objects.filter((item) => item.id && selectedIds.includes(item.id))
      : objects;
    if (!sourceObjects.length) {
      onError("Добавьте объекты в сцену перед публикацией модели.");
      return;
    }
    const model: ToolboxModel = {
      id: `model-${crypto.randomUUID()}`,
      name: `Модель ${toolboxModels.length + 1}`,
      author: "Игрок",
      description: "Пользовательская модель GameWorld",
      category: "Props",
      publishedAt: new Date().toISOString(),
      uses: 0,
      objects: sourceObjects.map(cloneObject),
    };
    try {
      const path = `${userId}/models/${model.id}.json`;
      const blob = new Blob([JSON.stringify(model)], { type: "application/json" });
      const { error: uploadError } = await supabase.storage.from("model-files").upload(path, blob, { upsert: false });
      if (uploadError) throw uploadError;
      setToolboxModels((items) => [model, ...items]);
    } catch (cause) {
      onError(getErrorMessage(cause, "Не удалось опубликовать модель."));
    }
  };

  const uploadCover = async (file?: File) => {
    if (!supabase || !file) return;
    if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) {
      onError("Выберите изображение размером не более 5 МБ.");
      return;
    }
    try {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${userId}/${game.id}/${crypto.randomUUID()}-${safeName}`;
      const { error: uploadError } = await supabase.storage.from("game-covers").upload(path, file, { upsert: false });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage.from("game-covers").getPublicUrl(path);
      setCoverUrl(data.publicUrl);
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "Не удалось загрузить изображение.");
    }
  };

  return <section className="editor-page studio-page">
    <div className="studio-titlebar">
      <button className="back-button" onClick={onBack}>← Все игры</button>
      <p className="eyebrow">GAMEWORLD STUDIO</p><h1>{game.title}</h1>
      <div className="studio-actions">
        <div className="transform-tools">
          <button className={transformMode === "translate" ? "active" : ""} title="Перемещение (W)" onClick={() => setTransformMode("translate")}>W</button>
          <button className={transformMode === "rotate" ? "active" : ""} title="Вращение (E)" onClick={() => setTransformMode("rotate")}>E</button>
          <button className={transformMode === "scale" ? "active" : ""} title="Масштабирование (R)" onClick={() => setTransformMode("scale")}>R</button>
        </div>
        <button className="icon-action" title="Отменить" onClick={undo} disabled={!past.length}>↶</button>
        <button className="icon-action" title="Повторить" onClick={redo} disabled={!future.length}>↷</button>
        <button className="button secondary" onClick={() => fileInput.current?.click()}>Обложка</button>
        <input ref={fileInput} hidden type="file" accept="image/*" onChange={(event) => void uploadCover(event.target.files?.[0])} />
        <button className="button secondary" disabled={busy || aiBusy} onClick={() => void save(false)}>{busy ? "Сохранение…" : "Сохранить"}</button>
        <button className="button primary" disabled={busy || aiBusy} onClick={() => void save(true)}>{game.published ? "Опубликовано" : "Опубликовать"}</button>
      </div>
    </div>
    <div className="studio-ribbon">
      <button onClick={duplicateSelected} disabled={!selectedIds.length}><b>Дублировать</b><small>Ctrl+D</small></button>
      <button onClick={deleteSelected} disabled={!selectedIds.length}><b>Удалить</b><small>Delete</small></button>
      <button onClick={groupSelected} disabled={selectedIds.length < 2}><b>Сгруппировать</b><small>Ctrl+G</small></button>
      <button onClick={ungroupSelected}><b>Разгруппировать</b><small>Ctrl+Shift+G</small></button>
    </div>
    <div className="studio-grid">
      <aside className="studio-left">
        <div className="studio-tabs">
          <button className={leftTab === "toolbox" ? "active" : ""} onClick={() => setLeftTab("toolbox")}>Toolbox</button>
          <button className={leftTab === "explorer" ? "active" : ""} onClick={() => setLeftTab("explorer")}>Explorer</button>
        </div>
        {leftTab === "toolbox" ? (
          <div className="toolbox-panel">
            <input value={toolboxQuery} onChange={(event) => setToolboxQuery(event.target.value)} placeholder="Поиск моделей" />
            <select value={toolboxCategory} onChange={(event) => setToolboxCategory(event.target.value as ToolboxCategory | "All")}>
              <option value="All">Все категории</option>
              {(["Buildings","Houses","Vehicles","Characters","Nature","Trees","Weapons","Furniture","Decorations","Tools","Props","Effects"] as ToolboxCategory[]).map((category) => <option key={category}>{category}</option>)}
            </select>
            <div className="primitive-grid">
              {([
                ["box","Block","▧"],["sphere","Sphere","◉"],["cylinder","Cylinder","◍"],["wedge","Wedge","◩"],
                ["corner_wedge","Corner Wedge","◸"],["plane","Plane","▬"],["cone","Cone","▲"],["torus","Torus","◎"],
                ["capsule","Capsule","▰"],["pyramid","Pyramid","△"],["spawn","Spawn Point","✦"]
              ] as [SceneObject["type"], string, string][]).map(([type, label, icon]) => (
                <button key={type} onClick={() => addObject(type)} title={label}><span>{icon}</span><small>{label}</small></button>
              ))}
            </div>
            <button className="button secondary publish-model" onClick={() => void publishModel()}>Опубликовать модель</button>
            <div className="model-list">
              {toolboxModels
                .filter((model) => toolboxCategory === "All" || model.category === toolboxCategory)
                .filter((model) => model.name.toLowerCase().includes(toolboxQuery.toLowerCase()))
                .map((model) => (
                  <div className="model-card" key={model.id}>
                    <div className="model-preview">{model.category === "Trees" ? "♠" : "◇"}</div>
                    <div><b>{model.name}</b><small>{model.author} · {model.category}</small><p>{model.description}</p><small>Использований: {model.uses}</small></div>
                    <button title="Вставить модель" onClick={() => insertToolboxModel(model)}>＋</button>
                  </div>
                ))}
            </div>
          </div>
        ) : (
          <ExplorerPanel objects={objects} groups={groups} selectedIds={selectedIds} setSelectedIds={setSelectedIds}
            setObjects={setObjects} setGroups={setGroups} commitScene={commitScene} deleteSelected={deleteSelected} />
        )}
      </aside>
      <div className="studio-viewport">
        {mode === "2d"
          ? <SceneViewport2D objects={objects} background={background} />
          : <SceneViewport objects={objects} selectedIds={selectedIds} transformMode={transformMode}
              onSelect={(id, additive) => setSelectedIds((current) => !id ? [] : additive ? (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]) : [id])}
              onTransform={(id, patch) => setObjects((items) => items.map((item) => item.id === id ? { ...item, ...patch } : item))}
              background={background} />}
      </div>
      <aside className="studio-inspector">
        <InspectorPanel objects={objects} selectedIds={selectedIds} groups={groups} setGroups={setGroups}
          updateSelected={updateSelected} commitScene={commitScene} duplicateSelected={duplicateSelected} deleteSelected={deleteSelected}
          setBackground={setBackground} background={background} />
      </aside>
    </div>
    <div className="studio-bottom">
      <div className="studio-tabs bottom-tabs">
        {(["output","console","script"] as const).map((tab) => <button key={tab} className={bottomTab === tab ? "active" : ""} onClick={() => setBottomTab(tab)}>
          {tab === "output" ? "Output" : tab === "console" ? "Console" : "Script Editor"}
        </button>)}
        <button className={bottomTab === "ai" ? "active" : ""} onClick={() => setBottomTab("ai")}>AI Assistant</button>
      </div>
      {bottomTab === "ai" ? (
        <AiGamePanel userId={userId} game={game} onGenerated={applyAiProject} onError={onError} onBusyChange={setAiBusy} />
      ) : bottomTab === "script" ? (
        <div className="script-panel">
          <div className="script-toolbar">
            <select value={language} onChange={(event) => {
              const next = event.target.value;
              if (!isScriptLanguage(next)) return;
              setLanguage(next);
              setScriptError("");
              if (next === "blocks") setScript(game.scene_data.script_code ?? "");
              else {
                const nextScript = scripts[next] ?? starterScript(mode, next);
                setScript(nextScript);
                setScripts((previous) => ({ ...previous, [next]: nextScript }));
              }
            }}>
              <option value="blocks">Block Coding</option><option value="lua">Lua</option><option value="python">Python</option><option value="javascript">JavaScript</option>
            </select>
            {running
              ? <button className="button secondary stop-script" onClick={() => scriptControllerRef.current?.abort()}>■ Stop</button>
              : <button className="button primary" onClick={() => void runScript()}>▶ Run</button>}
          </div>
          {language === "blocks" ? (
            <div ref={blockHostRef} className="blockly-host" aria-label="Редактор блоков" />
          ) : (
            <textarea className="code-editor" rows={10} spellCheck={false} value={script} onChange={(event) => {
              const value = event.target.value;
              setScript(value);
              setScriptError("");
              setScripts((previous) => ({ ...previous, [language]: value }));
            }} />
          )}
          {scriptError && <p className="form-error" role="alert">{scriptError}</p>}
        </div>
      ) : (
        <div className="output-panel">
          <div className="output-header">
            <span>{bottomTab === "console" ? "GameWorld Console" : "Script Output"}</span>
            <button className="output-clear" onClick={() => { setScriptOutput([]); setScriptError(""); }}>Clear</button>
          </div>
          {bottomTab === "console" && <p>Scripts execute in a time-limited Worker sandbox.</p>}
          <div className="output-log" role="log" aria-live="polite">
            {scriptOutput.map((entry, index) => <div className={`output-line output-${entry.level}`} key={`${index}-${entry.text}`}>
              <span>{entry.level.toUpperCase()}</span><code>{entry.line ? `Line ${entry.line}: ` : ""}{entry.text}</code>
            </div>)}
            {!scriptOutput.length && <p className="muted">{scriptError || "Run a script to see output here."}</p>}
          </div>
        </div>
      )}
    </div>
  </section>;
}

function InspectorPanel({
  objects, selectedIds, groups, setGroups, updateSelected, commitScene, duplicateSelected, deleteSelected,
  setBackground, background,
}: {
  objects: SceneObject[];
  selectedIds: string[];
  groups: SceneGroup[];
  setGroups: Dispatch<SetStateAction<SceneGroup[]>>;
  updateSelected: (patch: Partial<SceneObject>) => void;
  commitScene: () => void;
  duplicateSelected: () => void;
  deleteSelected: () => void;
  setBackground: (color: string) => void;
  background: string;
}) {
  const selected = objects.filter((item) => item.id && selectedIds.includes(item.id));
  const item = selected[0];
  const selectedGroups = groups.filter((group) => selectedIds.includes(group.id));
  const setVector = (axis: "position" | "rotation" | "size", index: number, value: number) => {
    if (!item) return;
    const current = item[axis] ?? (axis === "position" ? [0, 0, 0] : [1, 1, 1]);
    const next: [number, number, number] = [...current];
    next[index] = value;
    updateSelected({ [axis]: next });
  };
  const numericRow = (label: string, axis: "position" | "rotation" | "size", values: [number, number, number]) => (
    <div className="vector-row">
      <b>{label}</b>
      {(["X","Y","Z"] as const).map((name, index) => (
        <label key={name}><span>{name}</span><input type="number" step="0.1" value={values[index]} onChange={(event) => setVector(axis, index, Number(event.target.value) || 0)} /></label>
      ))}
    </div>
  );
  return (
    <div className="inspector-panel">
      <div className="inspector-heading"><b>Properties</b><span>{selectedIds.length ? `${selectedIds.length} selected` : "No selection"}</span></div>
      {item ? (
        <>
          <label className="inspector-name">Name<input value={item.name ?? ""} onChange={(event) => updateSelected({ name: event.target.value })} /></label>
          {numericRow("Position", "position", item.position)}
          {numericRow("Rotation", "rotation", item.rotation ?? [0, 0, 0])}
          {numericRow("Size", "size", item.size ?? [1, 1, 1])}
          <div className="inspector-section"><b>Appearance</b>
            <label>Color <div className="color-line"><input type="color" value={item.color} onChange={(event) => updateSelected({ color: event.target.value })} /><input type="text" value={item.color} onChange={(event) => /^#[0-9a-f]{6}$/i.test(event.target.value) && updateSelected({ color: event.target.value })} /></div></label>
            <div className="palette">{["#7c5cff","#31d6a0","#ffb86b","#ff5c7a","#ffffff","#7f8c8d","#2f80ed","#8b4513"].map((color) => <button key={color} style={{ background: color }} onClick={() => updateSelected({ color })} title={color} />)}</div>
            <label>Material<select value={item.material ?? "Plastic"} onChange={(event) => updateSelected({ material: event.target.value as SceneObject["material"] })}>
              {(["Plastic","Smooth Plastic","Wood","Metal","Concrete","Glass","Neon","Grass","Sand","Brick","Marble","Ice","Fabric"] as const).map((material) => <option key={material}>{material}</option>)}
            </select></label>
            <label>Transparency<input type="range" min="0" max="1" step="0.01" value={item.transparency ?? 0} onChange={(event) => updateSelected({ transparency: Number(event.target.value) })} /></label>
            <label>Reflectance<input type="range" min="0" max="1" step="0.01" value={item.reflectance ?? 0.1} onChange={(event) => updateSelected({ reflectance: Number(event.target.value) })} /></label>
            <label>Texture scale<input type="number" min="0.1" max="20" step="0.1" value={item.textureScale?.[0] ?? 1} onChange={(event) => updateSelected({ textureScale: [Number(event.target.value) || 1, item.textureScale?.[1] ?? 1] })} /></label>
          </div>
          <div className="inspector-section"><b>Behavior</b>
            <label className="check-line"><input type="checkbox" checked={item.anchored ?? true} onChange={(event) => updateSelected({ anchored: event.target.checked })} />Anchored</label>
            <label className="check-line"><input type="checkbox" checked={item.collision ?? true} onChange={(event) => updateSelected({ collision: event.target.checked })} />Collision</label>
            <label className="check-line"><input type="checkbox" checked={item.visible ?? true} onChange={(event) => updateSelected({ visible: event.target.checked })} />Visible</label>
          </div>
          <div className="inspector-actions"><button onClick={duplicateSelected}>Duplicate</button><button className="danger" onClick={deleteSelected}>Delete</button></div>
        </>
      ) : selectedGroups.length ? (
        <div className="inspector-section"><b>{selectedGroups[0].name}</b>
          <label>Group name<input value={selectedGroups[0].name} onChange={(event) => {
            commitScene();
            setGroups((items) => items.map((group) => group.id === selectedGroups[0].id ? { ...group, name: event.target.value } : group));
          }} /></label>
        </div>
      ) : (
        <div className="inspector-section"><b>World</b>
          <label>Background <div className="color-line"><input type="color" value={background} onChange={(event) => setBackground(event.target.value)} /><input value={background} onChange={(event) => /^#[0-9a-f]{6}$/i.test(event.target.value) && setBackground(event.target.value)} /></div></label>
        </div>
      )}
    </div>
  );
}

function ExplorerPanel({
  objects, groups, selectedIds, setSelectedIds, setObjects, setGroups, commitScene, deleteSelected,
}: {
  objects: SceneObject[];
  groups: SceneGroup[];
  selectedIds: string[];
  setSelectedIds: Dispatch<SetStateAction<string[]>>;
  setObjects: Dispatch<SetStateAction<SceneObject[]>>;
  setGroups: Dispatch<SetStateAction<SceneGroup[]>>;
  commitScene: () => void;
  deleteSelected: () => void;
}) {
  const [folders, setFolders] = useState<SceneGroup[]>([]);
  const topObjects = objects.filter((item) => !item.parentId);
  const toggleSelection = (id: string, additive: boolean) => {
    setSelectedIds((current) => additive ? (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]) : [id]);
  };
  const createFolder = () => {
    commitScene();
    setFolders((items) => [...items, { id: `folder-${crypto.randomUUID()}`, name: `Folder ${items.length + 1}`, objectIds: [] }]);
  };
  return (
    <div className="explorer-panel">
      <button className="explorer-folder" onClick={createFolder}>＋ Folder</button>
      <div className="explorer-root"><b>Workspace</b>
        {topObjects.map((item) => (
          <div key={item.id} className={`explorer-row${item.id && selectedIds.includes(item.id) ? " selected" : ""}`}
            onClick={(event) => toggleSelection(item.id!, event.ctrlKey || event.metaKey)}
            onDoubleClick={() => { const name = window.prompt("Название объекта", item.name ?? item.type); if (name?.trim()) { commitScene(); setObjects((items) => items.map((entry) => entry.id === item.id ? { ...entry, name: name.trim() } : entry)); } }}>
            <span>▧</span><span>{item.name ?? item.type}</span>
            <button title="Удалить" onClick={(event) => { event.stopPropagation(); setSelectedIds([item.id!]); deleteSelected(); }}>×</button>
          </div>
        ))}
        {groups.map((group) => (
          <div key={group.id}>
            <div className={`explorer-row group-row${selectedIds.includes(group.id) ? " selected" : ""}`} onClick={(event) => toggleSelection(group.id, event.ctrlKey || event.metaKey)}
              onDoubleClick={() => { const name = window.prompt("Название группы", group.name); if (name?.trim()) { commitScene(); setGroups((items) => items.map((entry) => entry.id === group.id ? { ...entry, name: name.trim() } : entry)); } }}>
              <span>▣</span><b>{group.name}</b>
            </div>
            {group.objectIds.map((id) => {
              const child = objects.find((item) => item.id === id);
              return child ? <div key={id} className={`explorer-row explorer-child${selectedIds.includes(id) ? " selected" : ""}`} onClick={(event) => toggleSelection(id, event.ctrlKey || event.metaKey)}><span>▧</span>{child.name ?? child.type}</div> : null;
            })}
          </div>
        ))}
        {folders.map((folder) => <div key={folder.id} className="explorer-row"><span>▰</span>{folder.name}</div>)}
      </div>
    </div>
  );
}

interface Actor {
  id: string;
  position: [number, number, number];
  color: string;
}

const noActors: Actor[] = [];

function GamePlayer({ game, userId, onBack }: { game: Game; userId: string; onBack: () => void }) {
  const mode = game.scene_data.mode ?? "3d";
  const language = game.scene_data.script_language ?? "lua";
  const script = language === "blocks"
    ? game.scene_data.script_code ?? ""
    : game.scene_data.scripts?.[language] ?? game.scene_data.script_code ?? "";
  const [status, setStatus] = useState("Подключаемся к игровому серверу…");
  const [position, setPosition] = useState<[number, number, number]>([0, 0.45, 0]);
  const [remotePlayers, setRemotePlayers] = useState<Record<string, [number, number, number]>>({});
  const [runtimeObjects, setRuntimeObjects] = useState(game.scene_data.objects ?? []);
  const [background, setBackground] = useState("#171922");
  const [scriptError, setScriptError] = useState("");
  const socketRef = useRef<WebSocket | null>(null);
  const gameServerUrl = import.meta.env.DEV
    ? `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/ws`
    : import.meta.env.VITE_GAME_SERVER_URL || "ws://localhost:8787/ws";

  useEffect(() => {
    if (!script.trim()) return;
    let active = true;
    const runtimeLanguage = language === "blocks" ? "javascript" : language;
    void runGameScript(script, runtimeLanguage, mode)
      .then((result) => {
        if (!active) return;
        setRuntimeObjects(result.objects.map(normalizeObject));
        setBackground(result.background);
      })
      .catch((cause: unknown) => {
        if (active) setScriptError(getErrorMessage(cause, "Не удалось выполнить скрипт игры."));
      });
    return () => { active = false; };
  }, [game.id, language, mode, script]);

  useEffect(() => {
    let active = true;
    let socket: WebSocket | null = null;
    const connect = async () => {
      try {
        if (!supabase) throw new Error("Supabase is not configured.");
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (!data.session) throw new Error("Сессия входа истекла. Войдите снова.");
        socket = new WebSocket(gameServerUrl);
        socketRef.current = socket;
        socket.addEventListener("open", () => {
          socket?.send(JSON.stringify({ type: "auth", token: data.session!.access_token }));
        });
        socket.addEventListener("message", (event) => {
          if (!active || typeof event.data !== "string") return;
          try {
            const packet: Record<string, unknown> = JSON.parse(event.data);
            if (packet.type === "ready") {
              socket?.send(JSON.stringify({ type: "join", gameId: game.id }));
            } else if (packet.type === "joined") {
              setStatus(`В игре · ${Number(packet.players) || 1} игрок.`);
              socket?.send(JSON.stringify({ type: "event", payload: { kind: "position", position: [0, 0.45, 0] } }));
            } else if (packet.type === "event" && typeof packet.userId === "string" && packet.userId !== userId) {
              const payload = packet.payload as Record<string, unknown> | null;
              if (payload?.kind === "position" && Array.isArray(payload.position) && payload.position.length === 3 &&
                payload.position.every((value) => typeof value === "number" && Number.isFinite(value))) {
                setRemotePlayers((items) => ({
                  ...items,
                  [packet.userId as string]: payload.position as [number, number, number],
                }));
              }
            } else if (packet.type === "error" && typeof packet.message === "string") {
              setStatus(packet.message);
            }
          } catch {
            setStatus("Получено некорректное сообщение сервера.");
          }
        });
        socket.addEventListener("close", () => {
          if (active) setStatus("Соединение с игровым сервером закрыто.");
        });
        socket.addEventListener("error", () => {
          if (active) setStatus("Не удалось подключиться к игровому серверу.");
        });
      } catch (cause) {
        if (active) setStatus(cause instanceof Error ? cause.message : "Не удалось подключиться к игре.");
      }
    };
    void connect();
    return () => {
      active = false;
      socket?.close();
      socketRef.current = null;
    };
  }, [game.id, gameServerUrl, userId]);

  const move = (dx: number, dz: number) => {
    setPosition((previous) => {
      const next: [number, number, number] = [
        Math.max(-8, Math.min(8, previous[0] + dx)),
        previous[1],
        Math.max(-8, Math.min(8, previous[2] + dz)),
      ];
      const socket = socketRef.current;
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "event", payload: { kind: "position", position: next } }));
      }
      return next;
    });
  };

  const actors: Actor[] = [
    { id: userId, position, color: "#ffc857" },
    ...Object.entries(remotePlayers).map(([id, remotePosition]) => ({ id, position: remotePosition, color: "#31d6a0" })),
  ];
  return <section className="editor-page">
    <div className="editor-heading"><div><button className="back-button" onClick={onBack}>← Все игры</button><p className="eyebrow">ИГРОВОЙ МИР</p><h1>{game.title}</h1></div>
      <span className="role-badge">{status}</span>
    </div>
    {scriptError && <p className="form-error" role="alert">{scriptError}</p>}
    {mode === "2d"
      ? <SceneViewport2D objects={runtimeObjects} actors={actors} background={background} />
      : <SceneViewport objects={runtimeObjects} actors={actors} background={background} />}
    <div className="player-controls">
      <p className="muted">Исследуй сцену с помощью кнопок управления.</p>
      <div className="direction-controls" aria-label="Управление игроком">
        <button onClick={() => move(0, -1)} aria-label="Вперёд">↑</button>
        <button onClick={() => move(-1, 0)} aria-label="Влево">←</button>
        <button onClick={() => move(0, 1)} aria-label="Назад">↓</button>
        <button onClick={() => move(1, 0)} aria-label="Вправо">→</button>
      </div>
    </div>
  </section>;
}

function SceneViewport({
  objects, actors = noActors, background = "#171922", selectedIds = [], transformMode = "translate",
  onSelect, onTransform,
}: {
  objects: SceneObject[];
  actors?: Actor[];
  background?: string;
  selectedIds?: string[];
  transformMode?: "translate" | "rotate" | "scale";
  onSelect?: (id: string, additive: boolean) => void;
  onTransform?: (id: string, patch: Partial<SceneObject>) => void;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stableObjects = useMemo(() => objects, [objects]);
  const stableActors = useMemo(() => actors, [actors]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(background);
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    const orbitTarget = new THREE.Vector3(0, 0, 0);
    camera.position.set(6, 5, 8);
    camera.lookAt(orbitTarget);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.domElement.tabIndex = 0;
    renderer.domElement.setAttribute("aria-label", "3D viewport. Use WASD to move the camera, right mouse button to orbit, and the wheel to zoom.");
    mount.appendChild(renderer.domElement);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x33334a, 2));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2);
    keyLight.position.set(4, 8, 5);
    scene.add(keyLight);
    const grid = new THREE.GridHelper(20, 20, 0x45495b, 0x303341);
    scene.add(grid);
    const meshById = new Map<string, THREE.Mesh>();
    const edgeById = new Map<string, THREE.LineSegments>();
    stableObjects.forEach((item) => {
      const size = item.size ?? [1, 1, 1];
      let geometry: THREE.BufferGeometry;
      if (item.type === "sphere") geometry = new THREE.SphereGeometry(0.5, 24, 16);
      else if (item.type === "cylinder") geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
      else if (item.type === "cone") geometry = new THREE.ConeGeometry(0.5, 1, 24);
      else if (item.type === "pyramid") geometry = new THREE.ConeGeometry(0.5, 1, 4);
      else if (item.type === "torus") geometry = new THREE.TorusGeometry(0.35, 0.12, 12, 32);
      else if (item.type === "capsule") geometry = new THREE.CapsuleGeometry(0.35, 0.35, 8, 16);
      else if (item.type === "plane") geometry = new THREE.PlaneGeometry(1, 1);
      else geometry = new THREE.BoxGeometry(1, 1, 1);
      const lowerMaterial = (item.material ?? "Plastic").toLowerCase();
      const material = new THREE.MeshPhysicalMaterial({
        color: item.color,
        transparent: (item.transparency ?? 0) > 0 || lowerMaterial === "glass",
        opacity: 1 - (item.transparency ?? 0),
        reflectivity: THREE.MathUtils.clamp(item.reflectance ?? 0.1, 0, 1),
        roughness: lowerMaterial.includes("metal") ? 0.25 : lowerMaterial === "glass" ? 0.08 : lowerMaterial === "wood" || lowerMaterial === "fabric" ? 0.82 : 0.48,
        metalness: lowerMaterial.includes("metal") ? 0.9 : 0,
        emissive: lowerMaterial === "neon" ? new THREE.Color(item.color) : new THREE.Color(0x000000),
        emissiveIntensity: lowerMaterial === "neon" ? 1.2 : 0,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData.id = item.id;
      mesh.position.set(...item.position);
      mesh.rotation.set(
        THREE.MathUtils.degToRad(item.rotation?.[0] ?? 0),
        THREE.MathUtils.degToRad(item.rotation?.[1] ?? 0),
        THREE.MathUtils.degToRad(item.rotation?.[2] ?? 0),
      );
      mesh.scale.set(...size);
      if (item.type === "plane") mesh.rotation.x = -Math.PI / 2;
      mesh.visible = item.visible ?? true;
      scene.add(mesh);
      meshById.set(item.id ?? "", mesh);
      if (item.id && selectedIds.includes(item.id)) {
        const edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(geometry),
          new THREE.LineBasicMaterial({ color: 0x9b8cff, depthTest: false }),
        );
        edges.position.copy(mesh.position);
        edges.rotation.copy(mesh.rotation);
        edges.scale.copy(mesh.scale);
        edges.renderOrder = 10;
        scene.add(edges);
        edgeById.set(item.id, edges);
      }
    });
    stableActors.forEach((actor) => {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.35, 18, 12),
        new THREE.MeshStandardMaterial({ color: actor.color, roughness: 0.4 }),
      );
      mesh.position.set(...actor.position);
      scene.add(mesh);
    });
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let activeId: string | null = null;
    let activeItem: SceneObject | null = null;
    let pendingSelection: { id: string; additive: boolean } | null = null;
    let liveTransform: Partial<SceneObject> = {};
    let lastX = 0;
    let lastY = 0;
    let dragging = false;
    let orbiting = false;
    let changedTransform = false;
    let azimuth = Math.atan2(camera.position.x, camera.position.z);
    let elevation = Math.atan2(camera.position.y, Math.sqrt(camera.position.x ** 2 + camera.position.z ** 2));
    let distance = camera.position.distanceTo(new THREE.Vector3(0, 0, 0));
    const updateOrbit = () => {
      camera.position.set(
        orbitTarget.x + distance * Math.cos(elevation) * Math.sin(azimuth),
        orbitTarget.y + distance * Math.sin(elevation),
        orbitTarget.z + distance * Math.cos(elevation) * Math.cos(azimuth),
      );
      camera.lookAt(orbitTarget);
    };
    const onPointerDown = (event: PointerEvent) => {
      renderer.domElement.focus({ preventScroll: true });
      lastX = event.clientX;
      lastY = event.clientY;
      if (event.button === 2 || event.altKey) {
        orbiting = true;
        renderer.domElement.setPointerCapture(event.pointerId);
        return;
      }
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects([...meshById.values()], false)[0];
      if (hit?.object.userData.id) {
        activeId = String(hit.object.userData.id);
        activeItem = stableObjects.find((item) => item.id === activeId) ?? null;
        pendingSelection = { id: activeId, additive: event.ctrlKey || event.metaKey };
        liveTransform = activeItem ? {
          position: [...activeItem.position],
          rotation: [...(activeItem.rotation ?? [0, 0, 0])],
          size: [...(activeItem.size ?? [1, 1, 1])],
        } : {};
        dragging = true;
      } else if (event.button === 0) {
        pendingSelection = { id: "", additive: false };
      }
      renderer.domElement.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;
      if (orbiting) {
        azimuth -= dx * 0.008;
        elevation = THREE.MathUtils.clamp(elevation + dy * 0.008, -1.2, 1.2);
        updateOrbit();
        return;
      }
      if (!dragging) {
        return;
      }
      if (!activeId || !activeItem) return;
      if (dx === 0 && dy === 0) return;
      const mesh = meshById.get(activeId);
      if (!mesh) return;
      changedTransform = true;
      if (transformMode === "translate") {
        const current = liveTransform.position ?? activeItem.position;
        const position: [number, number, number] = [current[0] + dx * 0.02, current[1] - dy * 0.02, current[2]];
        liveTransform = { ...liveTransform, position };
        mesh.position.set(...position);
      } else if (transformMode === "rotate") {
        const current = liveTransform.rotation ?? activeItem.rotation ?? [0, 0, 0];
        const rotation: [number, number, number] = [current[0], current[1] + dx, current[2] + dy];
        liveTransform = { ...liveTransform, rotation };
        mesh.rotation.set(
          THREE.MathUtils.degToRad(rotation[0]),
          THREE.MathUtils.degToRad(rotation[1]),
          THREE.MathUtils.degToRad(rotation[2]),
        );
      } else {
        const factor = Math.max(0.1, 1 + dx * 0.01);
        const current = liveTransform.size ?? activeItem.size ?? [1, 1, 1];
        const size: [number, number, number] = [
          Math.max(0.1, current[0] * factor),
          Math.max(0.1, current[1] * factor),
          Math.max(0.1, current[2] * factor),
        ];
        liveTransform = { ...liveTransform, size };
        mesh.scale.set(...size);
      }
      const edges = edgeById.get(activeId);
      if (edges) {
        edges.position.copy(mesh.position);
        edges.rotation.copy(mesh.rotation);
        edges.scale.copy(mesh.scale);
      }
    };
    const onPointerUp = () => {
      if (activeId && changedTransform) onTransform?.(activeId, liveTransform);
      if (pendingSelection) onSelect?.(pendingSelection.id, pendingSelection.additive);
      activeId = null;
      activeItem = null;
      pendingSelection = null;
      liveTransform = {};
      dragging = false;
      orbiting = false;
      changedTransform = false;
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      distance = THREE.MathUtils.clamp(distance + event.deltaY * 0.01, 2, 40);
      updateOrbit();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (!["w", "a", "s", "d"].includes(key)) return;
      const forward = camera.getWorldDirection(new THREE.Vector3());
      forward.y = 0;
      forward.normalize();
      const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
      const distancePerKey = Math.max(0.25, distance * 0.08);
      if (key === "w") orbitTarget.addScaledVector(forward, distancePerKey);
      if (key === "s") orbitTarget.addScaledVector(forward, -distancePerKey);
      if (key === "a") orbitTarget.addScaledVector(right, -distancePerKey);
      if (key === "d") orbitTarget.addScaledVector(right, distancePerKey);
      event.preventDefault();
      event.stopPropagation();
      updateOrbit();
    };
    const onContextMenu = (event: MouseEvent) => event.preventDefault();
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointercancel", onPointerUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
    renderer.domElement.addEventListener("keydown", onKeyDown);
    renderer.domElement.addEventListener("contextmenu", onContextMenu);
    const resize = () => {
      const width = Math.max(mount.clientWidth, 1);
      const height = Math.max(mount.clientHeight, 1);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    };
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(mount);
    let frame = 0;
    const render = () => {
      renderer.render(scene, camera);
      frame = requestAnimationFrame(render);
    };
    render();
    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointercancel", onPointerUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      renderer.domElement.removeEventListener("keydown", onKeyDown);
      renderer.domElement.removeEventListener("contextmenu", onContextMenu);
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
          object.geometry.dispose();
          const material = object.material;
          if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
          else material.dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [stableObjects, stableActors, background, selectedIds, transformMode]);

  return <div className="scene-viewport" ref={mountRef} aria-label="Предпросмотр 3D-сцены" />;
}

function SceneViewport2D({ objects, actors = noActors, background = "#171922" }: {
  objects: SceneObject[];
  actors?: Actor[];
  background?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    const context = canvas?.getContext("2d");
    if (!canvas || !parent || !context) return;

    const draw = () => {
      const width = Math.max(parent.clientWidth, 1);
      const height = Math.max(parent.clientHeight, 1);
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.fillStyle = background;
      context.fillRect(0, 0, width, height);
      context.strokeStyle = "#ffffff12";
      context.lineWidth = 1;
      for (let x = width / 2 % 40; x < width; x += 40) {
        context.beginPath();
        context.moveTo(x, 0);
        context.lineTo(x, height);
        context.stroke();
      }
      for (let y = height / 2 % 40; y < height; y += 40) {
        context.beginPath();
        context.moveTo(0, y);
        context.lineTo(width, y);
        context.stroke();
      }
      const drawObject = (item: SceneObject, color = item.color) => {
        const x = width / 2 + item.position[0] * 40;
        const y = height / 2 + item.position[2] * 40;
        context.fillStyle = color;
        if (item.type === "sphere") {
          context.beginPath();
          context.arc(x, y, 16, 0, Math.PI * 2);
          context.fill();
        } else {
          context.fillRect(x - 16, y - 16, 32, 32);
        }
      };
      objects.forEach((item) => drawObject(item));
      actors.forEach((actor) => drawObject({ type: "sphere", position: actor.position, color: actor.color }));
    };

    draw();
    const resizeObserver = new ResizeObserver(draw);
    resizeObserver.observe(parent);
    return () => resizeObserver.disconnect();
  }, [objects, actors, background]);

  return <div className="scene-viewport scene-viewport-2d"><canvas ref={canvasRef} aria-label="2D-сцена" /></div>;
}

function accountTenure(createdAt: string, now: Date) {
  const created = new Date(createdAt);
  let totalMonths = (now.getUTCFullYear() - created.getUTCFullYear()) * 12 + now.getUTCMonth() - created.getUTCMonth();
  if (now.getUTCDate() < created.getUTCDate()) totalMonths -= 1;
  const years = Math.floor(Math.max(totalMonths, 0) / 12);
  const months = Math.max(totalMonths, 0) % 12;
  const monthAnchor = new Date(Date.UTC(created.getUTCFullYear(), created.getUTCMonth() + Math.max(totalMonths, 0), 1));
  const finalDay = Math.min(created.getUTCDate(), new Date(Date.UTC(monthAnchor.getUTCFullYear(), monthAnchor.getUTCMonth() + 1, 0)).getUTCDate());
  monthAnchor.setUTCDate(finalDay);
  const days = Math.max(0, Math.floor((now.getTime() - monthAnchor.getTime()) / 86_400_000));
  return { years, months, days };
}

function isPlatformSummary(value: unknown): value is PlatformSummary {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return typeof item.account_created_at === "string"
    && typeof item.account_age_days === "number"
    && typeof item.playtime_balance === "number"
    && typeof item.total_seconds === "number"
    && typeof item.game_visits === "number"
    && typeof item.created_games === "number"
    && typeof item.inventory_count === "number"
    && (item.favorite_game === null || typeof item.favorite_game === "string")
    && typeof item.daily_streak === "number"
    && (item.last_claim_date === null || typeof item.last_claim_date === "string")
    && Array.isArray(item.milestones);
}

function ProfilePage({ profile, email, achievements, onProfile, onError }: {
  profile: Profile | null;
  email: string;
  achievements: Achievement[];
  onProfile: (value: Profile) => void;
  onError: (message: string) => void;
}) {
  const { language } = useI18n();
  const [name, setName] = useState(profile?.display_name ?? "");
  const [username, setUsername] = useState(profile?.username ?? "");
  const [characterName, setCharacterName] = useState(profile?.character_name ?? "");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<"profile" | "rewards" | "shop" | "inventory" | "avatar">("profile");
  const [summary, setSummary] = useState<PlatformSummary | null>(null);
  const [items, setItems] = useState<UGCItem[]>([]);
  const [inventory, setInventory] = useState<InventoryEntry[]>([]);
  const [rewards, setRewards] = useState<DailyReward[]>([]);
  const [equipment, setEquipment] = useState<Record<string, string>>({});
  const [outfits, setOutfits] = useState<Array<{ id: string; name: string; appearance: Record<string, string> }>>([]);
  const [avatarAppearance, setAvatarAppearance] = useState<AvatarAppearance>(() => ({ ...DEFAULT_AVATAR_APPEARANCE }));
  const [category, setCategory] = useState("All");
  const [rarity, setRarity] = useState("All");
  const [maxPrice, setMaxPrice] = useState("");
  const [now, setNow] = useState(() => new Date());
  const [submittingModel, setSubmittingModel] = useState(false);
  const [ugcName, setUgcName] = useState("");
  const [ugcDescription, setUgcDescription] = useState("");
  const [modelFile, setModelFile] = useState<File | null>(null);
  useEffect(() => {
    setName(profile?.display_name ?? "");
    setUsername(profile?.username ?? "");
    setCharacterName(profile?.character_name ?? "");
  }, [profile?.display_name, profile?.username, profile?.character_name]);

  useEffect(() => {
    if (!supabase || !profile?.id) return;
    let active = true;
    void (async () => {
      const refreshedProfile = await loadVerifiedProfile(profile.id);
      if (!active) return;
      onProfile(refreshedProfile);
    })().catch((cause: unknown) => {
      if (active) onError(getErrorMessage(cause, "Не удалось обновить профиль."));
    });
    return () => { active = false; };
  }, [profile?.id, onError, onProfile]);

  const refreshPlatformData = useCallback(async () => {
    if (!supabase || !profile) return;
    const [summaryResult, inventoryResult, rewardsResult, itemsResult, equipmentResult, outfitsResult, appearanceResult] = await Promise.all([
      supabase.rpc("get_platform_summary"),
      supabase.from("user_inventory").select("id,item_id,acquired_from,acquired_at").eq("user_id", profile.id).order("acquired_at", { ascending: false }),
      supabase.from("daily_rewards").select("reward_code,day_number,streak_days,title,description,playtime_amount,item_id").eq("active", true).order("day_number", { ascending: true }),
      supabase.from("ugc_items").select("id,creator_id,name,description,category,rarity,price_playtime,preview_url,moderation_status,published_at").order("price_playtime", { ascending: true }),
      supabase.from("avatar_equipment").select("slot,item_id").eq("user_id", profile.id),
      supabase.from("avatar_outfits").select("id,name,appearance").eq("user_id", profile.id).order("created_at", { ascending: false }),
      supabase.from("avatar_appearance").select("appearance").eq("user_id", profile.id).maybeSingle(),
    ]);
    if (appearanceResult.error?.code === "PGRST205" || appearanceResult.error?.code === "42P01") {
      throw new Error("Таблица public.avatar_appearance отсутствует в Supabase. Примените миграцию supabase/migrations/202611270007_avatar_editor.sql и обновите схему API.");
    }
    for (const result of [summaryResult, inventoryResult, rewardsResult, itemsResult, equipmentResult, outfitsResult, appearanceResult]) {
      if (result.error) throw result.error;
    }
    if (!isPlatformSummary(summaryResult.data)) throw new Error("Сервер вернул некорректную статистику профиля.");
    setSummary(summaryResult.data);
    setInventory((inventoryResult.data ?? []) as InventoryEntry[]);
    setRewards((rewardsResult.data ?? []) as DailyReward[]);
    setItems((itemsResult.data ?? []) as UGCItem[]);
    setEquipment(Object.fromEntries((equipmentResult.data ?? []).map((entry) => [entry.slot, entry.item_id])));
    setOutfits((outfitsResult.data ?? []) as Array<{ id: string; name: string; appearance: Record<string, string> }>);
    const savedAppearance = parseAvatarAppearance(appearanceResult.data?.appearance);
    setAvatarAppearance((current) => current.rigType === savedAppearance.rigType
      && current.skinColor === savedAppearance.skinColor
      && current.bodyScale === savedAppearance.bodyScale
      && current.motion === savedAppearance.motion ? current : savedAppearance);
  }, [profile]);

  useEffect(() => {
    if (!profile) return;
    void refreshPlatformData().catch((cause: unknown) => onError(getErrorMessage(cause, "Не удалось загрузить данные профиля.")));
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [profile, refreshPlatformData, onError]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase || !profile) return;
    setBusy(true);
    setNotice("");
    try {
      const { error: saveError } = await supabase.rpc("save_profile_details", {
        p_display_name: name,
        p_username: username,
        p_character_name: characterName,
      });
      if (saveError) throw saveError;
      onProfile(await loadVerifiedProfile(profile.id));
      setTab("profile");
      setNotice("Профиль сохранён.");
    } catch (cause) {
      onError(getErrorMessage(cause, "Не удалось сохранить профиль."));
    } finally {
      setBusy(false);
    }
  };

  const claimReward = async () => {
    if (!supabase) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("claim_daily_reward");
      if (error) throw error;
      const result = data as { claimed?: boolean; title?: string; streak_days?: number };
      setNotice(result.claimed ? `Награда получена: ${result.title ?? "Daily Reward"}. Серия: ${result.streak_days ?? 0} дней.` : "Награду за сегодня уже забрали.");
      await refreshPlatformData();
    } catch (cause) {
      onError(getErrorMessage(cause, "Не удалось получить ежедневную награду."));
    } finally {
      setBusy(false);
    }
  };

  const buyItem = async (item: UGCItem) => {
    if (!supabase) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("purchase_ugc_item", {
        target_item_id: item.id,
        client_request_id: crypto.randomUUID(),
      });
      if (error) throw error;
      const result = data as { purchased?: boolean; duplicate_request?: boolean };
      setNotice(result.duplicate_request ? "Покупка уже была обработана." : `${item.name} добавлен в инвентарь.`);
      await refreshPlatformData();
    } catch (cause) {
      onError(getErrorMessage(cause, "Покупка не выполнена."));
    } finally {
      setBusy(false);
    }
  };

  const toggleEquipment = async (item: UGCItem) => {
    if (!supabase) return;
    const slotByCategory: Record<string, string> = {
      Shirts: "shirt", Pants: "pants", "T-Shirts": "tshirt", Hair: "hair", Hats: "hat",
      "Layered Clothing": "layered", Jackets: "jacket", Hoodies: "hoodie", Shoes: "shoes",
      Faces: "face", Glasses: "glasses", Accessories: "accessory", "Back Accessories": "back",
      "Shoulder Accessories": "shoulder", "Neck Accessories": "neck", Animations: "animation", Emotes: "emote",
      Skins: "skin", Bundles: "bundle",
    };
    const slot = slotByCategory[item.category];
    if (!slot) {
      setNotice("Этот тип модели хранится в инвентаре, но пока не поддерживает экипировку.");
      return;
    }
    const { error } = equipment[slot]
      ? await supabase.rpc("unequip_avatar_slot", { target_slot: slot })
      : await supabase.rpc("equip_inventory_item", { target_item_id: item.id, target_slot: slot });
    if (error) {
      onError(getErrorMessage(error, "Не удалось изменить экипировку."));
      return;
    }
    await refreshPlatformData();
  };

  const saveOutfit = async () => {
    if (!supabase || !profile) return;
    const outfitName = window.prompt("Название комплекта", `Образ ${outfits.length + 1}`)?.trim();
    if (!outfitName) return;
    const { error } = await supabase.from("avatar_outfits").insert({
      user_id: profile.id,
      name: outfitName,
      appearance: { ...equipment, bodyColor: avatarAppearance.skinColor, rigType: avatarAppearance.rigType, bodyScale: String(avatarAppearance.bodyScale), motion: avatarAppearance.motion },
    });
    if (error) onError(getErrorMessage(error, "Не удалось сохранить комплект."));
    else await refreshPlatformData();
  };

  const saveAvatarAppearance = async () => {
    if (!supabase || !profile) return;
    setBusy(true);
    try {
      const { error } = await supabase.from("avatar_appearance").upsert({
        user_id: profile.id,
        appearance: avatarAppearance,
      }, { onConflict: "user_id" });
      if (error) throw error;
      setNotice("Внешность аватара сохранена.");
    } catch (cause) {
      onError(getErrorMessage(cause, "Не удалось сохранить внешность аватара."));
    } finally {
      setBusy(false);
    }
  };

  const applyOutfit = async (outfitId: string) => {
    if (!supabase || !profile) return;
    try {
      const { error } = await supabase.rpc("apply_avatar_outfit", { target_outfit_id: outfitId });
      if (error) throw error;
      const outfit = outfits.find((item) => item.id === outfitId);
      if (outfit) {
        const nextAppearance = parseAvatarAppearance({
          rigType: outfit.appearance.rigType,
          skinColor: outfit.appearance.bodyColor,
          bodyScale: Number(outfit.appearance.bodyScale ?? 1),
          motion: outfit.appearance.motion,
        });
        const { error: appearanceError } = await supabase.from("avatar_appearance").upsert({
          user_id: profile.id,
          appearance: nextAppearance,
        }, { onConflict: "user_id" });
        if (appearanceError) throw appearanceError;
        setAvatarAppearance(nextAppearance);
      }
      setNotice("Комплект применён.");
      await refreshPlatformData();
    } catch (cause) {
      onError(getErrorMessage(cause, "Не удалось применить комплект."));
    }
  };

  const renameOutfit = async (outfit: { id: string; name: string }) => {
    if (!supabase || !profile) return;
    const nameValue = window.prompt("Новое название комплекта", outfit.name)?.trim();
    if (!nameValue || nameValue === outfit.name) return;
    const { error } = await supabase.from("avatar_outfits").update({ name: nameValue }).eq("id", outfit.id).eq("user_id", profile.id);
    if (error) onError(getErrorMessage(error, "Не удалось переименовать комплект."));
    else await refreshPlatformData();
  };

  const deleteOutfit = async (outfitId: string) => {
    if (!supabase || !profile || !window.confirm("Удалить этот комплект?")) return;
    const { error } = await supabase.from("avatar_outfits").delete().eq("id", outfitId).eq("user_id", profile.id);
    if (error) onError(getErrorMessage(error, "Не удалось удалить комплект."));
    else await refreshPlatformData();
  };

  const submitModel = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase || !profile || !modelFile) return;
    if (modelFile.size > 5 * 1024 * 1024 || !modelFile.name.toLowerCase().endsWith(".json")) {
      onError("Загрузите JSON-модель до 5 МБ. Исполняемые файлы запрещены.");
      return;
    }
    setSubmittingModel(true);
    let uploadedPath = "";
    try {
      const parsed: unknown = JSON.parse(await modelFile.text());
      if (!parsed || typeof parsed !== "object" || !("objects" in parsed) || !Array.isArray(parsed.objects) || parsed.objects.length < 1 || parsed.objects.length > 500) {
        throw new Error("Модель должна содержать массив objects размером от 1 до 500 объектов.");
      }
      const allowedTypes = new Set(["box","sphere","cylinder","wedge","corner_wedge","plane","cone","torus","capsule","pyramid","spawn"]);
      const safeObjects: Array<Record<string, unknown>> = [];
      for (const candidate of parsed.objects) {
        if (!candidate || typeof candidate !== "object") throw new Error("В файле найдена некорректная запись объекта.");
        const object = candidate as Record<string, unknown>;
        const position = object.position;
        const size = object.size;
        if (typeof object.type !== "string" || !allowedTypes.has(object.type) ||
          !Array.isArray(position) || position.length !== 3 ||
          !position.every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate) && Math.abs(coordinate) <= 10_000) ||
          (size !== undefined && (!Array.isArray(size) || size.length !== 3 ||
            !size.every((dimension) => typeof dimension === "number" && Number.isFinite(dimension) && dimension > 0 && dimension <= 10_000))) ||
          typeof object.color !== "string" || !/^#[0-9a-f]{6}$/i.test(object.color)) {
          throw new Error("Модель содержит неподдерживаемые типы или некорректные координаты/цвета.");
        }
        safeObjects.push({
          type: object.type,
          position,
          color: object.color,
          ...(typeof object.name === "string" ? { name: object.name.slice(0, 80) } : {}),
          ...(Array.isArray(size) ? { size } : {}),
        });
      }
      const fileId = crypto.randomUUID();
      uploadedPath = `${profile.id}/ugc/${fileId}.json`;
      const safePayload = JSON.stringify({ objects: safeObjects });
      const { error: uploadError } = await supabase.storage.from("model-files").upload(
        uploadedPath, new Blob([safePayload], { type: "application/json" }), { contentType: "application/json", upsert: false },
      );
      if (uploadError) throw uploadError;
      const { error: insertError } = await supabase.from("ugc_items").insert({
        creator_id: profile.id,
        name: ugcName.trim(),
        description: ugcDescription.trim(),
        category: "Models",
        rarity: "Common",
        price_playtime: 10,
        asset_path: uploadedPath,
        moderation_status: "pending",
      });
      if (insertError) throw insertError;
      setUgcName("");
      setUgcDescription("");
      setModelFile(null);
      setNotice("Модель отправлена на модерацию. Скрипты из файла не исполняются.");
      await refreshPlatformData();
    } catch (cause) {
      if (uploadedPath) {
        const { error: cleanupError } = await supabase.storage.from("model-files").remove([uploadedPath]);
        if (cleanupError) onError(`Модель не зарегистрирована; не удалось удалить временный файл: ${cleanupError.message}`);
      }
      onError(getErrorMessage(cause, "Не удалось отправить модель."));
    } finally {
      setSubmittingModel(false);
    }
  };

  const claimedToday = Boolean(summary?.last_claim_date && summary.last_claim_date === new Date().toISOString().slice(0, 10));
  const tomorrowUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  const untilReward = Math.max(0, Math.floor((tomorrowUtc - now.getTime()) / 1000));
  const countdown = `${String(Math.floor(untilReward / 3600)).padStart(2, "0")}:${String(Math.floor((untilReward % 3600) / 60)).padStart(2, "0")}:${String(untilReward % 60).padStart(2, "0")}`;
  const filteredItems = items.filter((item) => item.moderation_status === "approved" &&
    (category === "All" || item.category === category) && (rarity === "All" || item.rarity === rarity) &&
    (maxPrice === "" || item.price_playtime <= Number(maxPrice)));
  const ownedIds = new Set(inventory.map((entry) => entry.item_id));
  const dateCreated = summary?.account_created_at ?? null;
  const tenure = dateCreated ? accountTenure(dateCreated, now) : null;
  const usernameAvailableAt = profile?.username_changed_at
    ? new Date(new Date(profile.username_changed_at).getTime() + 14 * 86_400_000)
    : null;
  const canChangeUsername = !usernameAvailableAt || now >= usernameAvailableAt;
  const avatarWearables = useMemo<AvatarWearable[]>(() => Object.values(equipment)
    .map((itemId) => items.find((item) => item.id === itemId))
    .filter((item): item is UGCItem => Boolean(item))
    .map((item) => ({ name: item.name, category: item.category })), [equipment, items]);
  const milestones = [7,30,100,365,730,1095,1825];
  const playtimeText = `${Math.floor((summary?.total_seconds ?? 0) / 3600)} ч ${Math.floor(((summary?.total_seconds ?? 0) % 3600) / 60)} мин`;

  return <section className="profile-page">
    <p className="eyebrow">ТВОЙ АККАУНТ</p><h1>Профиль</h1>
    <div className="profile-system-tabs">
      {([
        ["profile","Профиль"],["rewards","Награды"],["shop","Магазин"],["inventory","Инвентарь"],["avatar","Аватар"]
      ] as const).map(([key, label]) => <button key={key} className={tab === key ? "active" : ""} onClick={() => setTab(key)}>{label}</button>)}
    </div>
    {notice && <p className="form-success profile-notice" role="status">{notice}</p>}
    {tab === "profile" && <div className="profile-grid">
      <form className="panel form-panel" onSubmit={(event) => void save(event)}>
        <div className="profile-avatar">{(profile?.display_name ?? profile?.username)?.[0]?.toUpperCase() ?? "U"}</div>
        <label>Display Name<input required minLength={2} maxLength={40} value={name} onChange={(event) => { setName(event.target.value); setNotice(""); }} /></label>
        <label>Original Username
          <div className="username-input"><span>@</span><input required minLength={3} maxLength={24} pattern="[A-Za-z0-9_-]{3,24}" value={username} disabled={!canChangeUsername} onChange={(event) => { setUsername(event.target.value.replace(/^@/, "")); setNotice(""); }} /></div>
          <small className="username-hint">{canChangeUsername ? "Username is unique and can be changed once every 14 days." : `Next change available ${new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(usernameAvailableAt!)}`}</small>
        </label>
        <label>Character Name <span className="muted">(optional)</span><input maxLength={40} value={characterName} onChange={(event) => { setCharacterName(event.target.value); setNotice(""); }} /></label>
        <label>Email<input readOnly value={email} /></label>
        <div className="role-line"><span>Роль</span><strong className="role-badge">{profile ? userRoleLabel(profile.role) : "Роль загружается…"}</strong></div>
        <div className="role-line"><span>Supabase Auth UUID</span><code>{profile?.id}</code></div>
        <button className="button primary" disabled={busy}>{busy ? "Сохраняем…" : "Сохранить профиль"}</button>
      </form>
      <div className="panel profile-stat-panel">
        <p className="eyebrow">АККАУНТ И АКТИВНОСТЬ</p>
        <div className="account-created">Account created · {dateCreated ? new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "UTC" }).format(new Date(dateCreated)) : "—"}</div>
        <h2>Account age · {summary ? `${summary.account_age_days} days` : "—"}</h2>
        <p>Member for {tenure ? `${tenure.years ? `${tenure.years} years, ` : ""}${tenure.months} months, ${tenure.days} days` : "—"}</p>
        <div className="platform-stat-grid">
          <div><b>{summary?.playtime_balance ?? "—"}</b><small>PlayTime</small></div>
          <div><b>{summary ? playtimeText : "—"}</b><small>Время в играх</small></div>
          <div><b>{summary?.game_visits ?? "—"}</b><small>Сессии игр</small></div>
          <div><b>{summary?.created_games ?? "—"}</b><small>Создано игр</small></div>
          <div><b>{summary?.favorite_game ?? "—"}</b><small>Любимая игра</small></div>
          <div><b>{summary?.daily_streak ?? "—"}</b><small>Дней серии</small></div>
        </div>
        <div className="milestone-list">{milestones.map((day) => <span key={day} className={summary?.milestones.includes(day) ? "earned" : ""}>{day === 730 ? "2 года" : day === 1095 ? "3 года" : day === 1825 ? "5 лет" : `${day} дн.`}</span>)}</div>
      </div>
      <div className="panel achievement-panel"><p className="eyebrow">НАГРАДЫ</p><h2>Достижения</h2>
        {achievements.length ? achievements.map((item) => <div className="achievement-row" key={item.id}><span>✦</span><div><b>{item.title}</b><p>{item.description}</p></div></div>) : <p className="muted">Пока нет полученных достижений.</p>}
      </div>
    </div>}
    {tab === "rewards" && <section className="panel rewards-panel">
      <div className="section-heading"><div><p className="eyebrow">DAILY REWARDS</p><h2>Серия: {summary?.daily_streak ?? 0} дней</h2></div><b>Следующая награда через {countdown}</b></div>
      <div className="reward-calendar">{Array.from({ length: 7 }, (_, index) => {
        const reward = rewards.find((entry) => entry.day_number === index + 1);
        const completed = Boolean(summary && summary.daily_streak > index && (summary.last_claim_date !== null));
        return <div key={index} className={`reward-day${completed ? " completed" : ""}`}><small>ДЕНЬ {index + 1}</small><b>{reward?.title ?? "Награда"}</b><span>{reward?.description ?? ""}</span><strong>{reward?.playtime_amount ? `${reward.playtime_amount} PlayTime` : "UGC"}</strong></div>;
      })}</div>
      <div className="milestone-list reward-milestones">{[30,60,90,180,365].map((day) => <span key={day} className={(summary?.daily_streak ?? 0) >= day ? "earned" : ""}>{day} дней: {rewards.find((reward) => reward.streak_days === day)?.title ?? "Бонус"}</span>)}</div>
      <button className="button primary" disabled={busy || claimedToday} onClick={() => void claimReward()}>{claimedToday ? "Награда уже получена сегодня" : busy ? "Получаем…" : "Забрать награду"}</button>
    </section>}
    {tab === "shop" && <section className="panel shop-panel">
      <div className="section-heading"><div><p className="eyebrow">UGC STORE</p><h2>Магазин за игровое время</h2></div><b>Баланс: {summary?.playtime_balance ?? 0} PlayTime</b></div>
      <div className="shop-filters">
        <label>Категория<select value={category} onChange={(event) => setCategory(event.target.value)}><option>All</option>{["Shirts","Pants","T-Shirts","Layered Clothing","Jackets","Hoodies","Shoes","Hair","Hats","Faces","Glasses","Accessories","Back Accessories","Shoulder Accessories","Neck Accessories","Animations","Emotes","Bundles","Skins","Effects","Models"].map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>Редкость<select value={rarity} onChange={(event) => setRarity(event.target.value)}><option>All</option>{["Common","Uncommon","Rare","Epic","Legendary"].map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>Максимальная цена<input type="number" min="0" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} placeholder="Любая" /></label>
      </div>
      <div className="ugc-grid">{filteredItems.map((item) => <article className="ugc-card" key={item.id}>
        <div className="ugc-preview"><img src={item.preview_url ?? avatarItemPreview(item.category, item.name)} alt="" /></div>
        <div><span className={`rarity-${item.rarity.toLowerCase()}`}>{item.rarity}</span><h3>{item.name}</h3><p>{item.description}</p><small>{item.category}</small></div>
        <button className="button secondary" disabled={busy || ownedIds.has(item.id)} onClick={() => void buyItem(item)}>{ownedIds.has(item.id) ? "В инвентаре" : `${item.price_playtime} PlayTime`}</button>
      </article>)}</div>
      {!filteredItems.length && <p className="muted">Нет одобренных товаров по выбранным фильтрам.</p>}
    </section>}
    {tab === "inventory" && <section className="panel inventory-panel">
      <div className="section-heading"><div><p className="eyebrow">YOUR COLLECTION</p><h2>Инвентарь · {inventory.length}</h2></div><button className="button secondary" onClick={() => void refreshPlatformData()}>Обновить</button></div>
      <div className="ugc-grid">{inventory.map((entry) => {
        const item = items.find((candidate) => candidate.id === entry.item_id);
        if (!item) return null;
        const slot = ({ Shirts:"shirt",Pants:"pants","T-Shirts":"tshirt","Layered Clothing":"layered",Jackets:"jacket",Hoodies:"hoodie",Shoes:"shoes",Hair:"hair",Hats:"hat",Faces:"face",Glasses:"glasses",Accessories:"accessory","Back Accessories":"back","Shoulder Accessories":"shoulder","Neck Accessories":"neck",Animations:"animation",Emotes:"emote",Skins:"skin",Bundles:"bundle" } as Record<string,string>)[item.category];
        return <article className="ugc-card" key={entry.id}><div className="ugc-preview"><img src={item.preview_url ?? avatarItemPreview(item.category, item.name)} alt="" /></div><div><span>{entry.acquired_from}</span><h3>{item.name}</h3><small>{item.category}</small></div>{slot && <button className="button secondary" onClick={() => void toggleEquipment(item)}>{equipment[slot] === item.id ? "Снять" : "Надеть"}</button>}</article>;
      })}</div>
      {!inventory.length && <p className="muted">Здесь появятся купленные и полученные предметы.</p>}
    </section>}
    {tab === "avatar" && <section className="panel avatar-panel">
      <div className="section-heading"><div><p className="eyebrow">AVATAR</p><h2>Персонаж и экипировка</h2></div><button className="button primary" onClick={() => void saveOutfit()}>Сохранить комплект</button></div>
      <div className="avatar-builder">
        <div className="avatar-preview"><AvatarPreview appearance={avatarAppearance} wearables={avatarWearables} /></div>
        <div className="avatar-controls">
          <label>Тип персонажа<select value={avatarAppearance.rigType} onChange={(event) => {
            if (event.target.value === "R6" || event.target.value === "R15") setAvatarAppearance((current) => ({ ...current, rigType: event.target.value as AvatarAppearance["rigType"] }));
          }}><option value="R6">R6 · 6 частей</option><option value="R15">R15 · сегментированные части</option></select></label>
          <label>Цвет кожи<div className="color-line"><input type="color" value={avatarAppearance.skinColor} onChange={(event) => setAvatarAppearance((current) => ({ ...current, skinColor: event.target.value }))} /><input value={avatarAppearance.skinColor} onChange={(event) => /^#[\da-f]{6}$/i.test(event.target.value) && setAvatarAppearance((current) => ({ ...current, skinColor: event.target.value }))} /></div></label>
          <label>Пропорции<input type="range" min="0.7" max="1.4" step="0.05" value={avatarAppearance.bodyScale} onChange={(event) => setAvatarAppearance((current) => ({ ...current, bodyScale: Number(event.target.value) }))} /></label>
          <label>Анимация<select value={avatarAppearance.motion} onChange={(event) => {
            const nextMotion = event.target.value;
            if (isAvatarMotion(nextMotion)) setAvatarAppearance((current) => ({ ...current, motion: nextMotion }));
          }}>{["Idle","Walk","Run","Jump","Fall","Dance"].map((motion) => <option key={motion}>{motion}</option>)}</select></label>
          <p className="muted">Перетаскивайте превью для вращения; колесо мыши меняет масштаб камеры. Выбранная одежда и аксессуары визуально надеваются на 3D-модель.</p>
          <button className="button secondary" disabled={busy} onClick={() => void saveAvatarAppearance()}>{busy ? "Сохранение…" : "Сохранить внешность"}</button>
        </div>
      </div>
      <div className="outfit-list">{outfits.map((outfit) => <div key={outfit.id}><b>{outfit.name}</b><small>{Object.keys(outfit.appearance).filter((key) => !["bodyColor","rigType","bodyScale","motion","shirtColor"].includes(key)).length} предметов</small><div className="outfit-actions"><button className="button secondary" onClick={() => void applyOutfit(outfit.id)}>Надеть</button><button className="button secondary" onClick={() => void renameOutfit(outfit)}>Переименовать</button><button className="button secondary" onClick={() => void deleteOutfit(outfit.id)}>Удалить</button></div></div>)}</div>
    </section>}
    <section className="panel ugc-submit-panel">
      <details><summary>Опубликовать собственную JSON-модель на модерацию</summary>
        <form className="ugc-submit-form" onSubmit={(event) => void submitModel(event)}>
          <label>Название<input required minLength={2} maxLength={80} value={ugcName} onChange={(event) => setUgcName(event.target.value)} /></label>
          <label>Описание<textarea maxLength={500} value={ugcDescription} onChange={(event) => setUgcDescription(event.target.value)} /></label>
          <label>JSON-модель<input required type="file" accept=".json,application/json" onChange={(event) => setModelFile(event.target.files?.[0] ?? null)} /></label>
          <button className="button secondary" disabled={submittingModel || !modelFile}>{submittingModel ? "Отправка…" : "Отправить на модерацию"}</button>
        </form>
      </details>
    </section>
  </section>;
}

function AdminPage({ role, onError }: { role: UserRole; onError: (message: string) => void }) {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [managedGames, setManagedGames] = useState<Array<Pick<Game, "id" | "title" | "owner_id" | "published" | "created_at">>>([]);
  const [blockedIds, setBlockedIds] = useState<Set<string>>(() => new Set());
  const [pendingItems, setPendingItems] = useState<UGCItem[]>([]);
  const [busyId, setBusyId] = useState("");
  useEffect(() => {
    if (!supabase || (role !== "OWNER" && role !== "ADMIN")) return;
    const client = supabase;
    let active = true;
    const load = async () => {
      const { data: profileRows, error: profileError } = await client
        .from("profiles")
        .select("id,display_name,username,username_changed_at,character_name,role,created_at,language_preference,theme,background_settings,last_seen_at")
        .order("created_at", { ascending: false });
      if (profileError) throw profileError;
      if (!profileRows?.length) {
        if (active) setProfiles([]);
        return;
      }
      const loadedProfiles = profileRows.map((item) => {
        return {
          id: item.id,
          display_name: item.display_name,
          username: item.username,
          username_changed_at: item.username_changed_at,
          character_name: item.character_name,
          role: parseUserRole(item.role),
          created_at: item.created_at,
          language_preference: isLanguagePreference(item.language_preference) ? item.language_preference : "auto",
          theme: item.theme,
          background_settings: item.background_settings ?? {},
          last_seen_at: item.last_seen_at,
        };
      });
      if (active) setProfiles(loadedProfiles);
      const { data: suspensions, error: suspensionError } = await client
        .from("platform_suspensions")
        .select("user_id,suspended_until");
      if (suspensionError) throw suspensionError;
      const blocked = new Set((suspensions ?? [])
        .filter((entry) => entry.suspended_until === null || new Date(entry.suspended_until).getTime() > Date.now())
        .map((entry) => entry.user_id));
      if (active) setBlockedIds(blocked);
      const { data: games, error: gamesError } = await client
        .from("games")
        .select("id,title,owner_id,published,created_at")
        .order("created_at", { ascending: false });
      if (gamesError) throw gamesError;
      if (active) setManagedGames(games ?? []);
      if (role === "OWNER") {
        const { data: pending, error: moderationError } = await client
          .from("ugc_items")
          .select("id,creator_id,name,description,category,rarity,price_playtime,preview_url,moderation_status,published_at")
          .eq("moderation_status", "pending")
          .order("created_at", { ascending: true });
        if (moderationError) throw moderationError;
        if (active) setPendingItems((pending ?? []) as UGCItem[]);
      }
    };
    void load().catch((cause: unknown) => {
      if (active) onError(cause instanceof Error ? cause.message : "Не удалось загрузить пользователей.");
    });
    return () => { active = false; };
  }, [role, onError]);

  const toggleGamePublication = async (gameId: string, published: boolean) => {
    if (!supabase || (role !== "OWNER" && role !== "ADMIN")) return;
    setBusyId(gameId);
    try {
      const { data, error } = await supabase
        .from("games")
        .update({ published })
        .eq("id", gameId)
        .select("id,published")
        .single();
      if (error) throw error;
      setManagedGames((games) => games.map((game) =>
        game.id === data.id ? { ...game, published: data.published } : game,
      ));
    } catch (cause) {
      onError(getErrorMessage(cause, "Не удалось изменить публикацию игры."));
    } finally {
      setBusyId("");
    }
  };

  const changeRole = async (userId: string, nextRole: UserRole) => {
    if (!supabase) return;
    setBusyId(userId);
    try {
      const { error } = await supabase.rpc("set_profile_role", {
        target_user_id: userId,
        next_role: nextRole,
      });
      if (error) throw error;
      setProfiles((items) => items.map((item) => item.id === userId ? { ...item, role: nextRole } : item));
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : "Не удалось изменить роль.");
    } finally {
      setBusyId("");
    }
  };

  const moderateItem = async (itemId: string, nextStatus: "approved" | "rejected") => {
    if (!supabase || role !== "OWNER") return;
    setBusyId(itemId);
    try {
      const { error } = await supabase.rpc("moderate_ugc_item", { target_item_id: itemId, next_status: nextStatus });
      if (error) throw error;
      setPendingItems((items) => items.filter((item) => item.id !== itemId));
    } catch (cause) {
      onError(getErrorMessage(cause, "Не удалось изменить статус модели."));
    } finally {
      setBusyId("");
    }
  };

  const toggleSuspension = async (userId: string) => {
    if (!supabase || (role !== "OWNER" && role !== "ADMIN")) return;
    const blocked = !blockedIds.has(userId);
    setBusyId(userId);
    try {
      const { error } = await supabase.rpc("set_user_suspension", {
        target_user_id: userId,
        blocked,
        suspension_reason: "Platform moderation",
        duration_hours: null,
      });
      if (error) throw error;
      setBlockedIds((ids) => {
        const next = new Set(ids);
        if (blocked) next.add(userId);
        else next.delete(userId);
        return next;
      });
    } catch (cause) {
      onError(getErrorMessage(cause, "Не удалось изменить блокировку пользователя."));
    } finally {
      setBusyId("");
    }
  };

  return <section className="admin-page"><p className="eyebrow">УПРАВЛЕНИЕ ПЛАТФОРМОЙ</p><h1>Админ-панель</h1>
    <div className="panel admin-panel"><div className="section-heading"><div><h2>Пользователи</h2><p className="muted">Выдавать роль OWNER может только действующий OWNER.</p></div><span className="role-badge">{role}</span></div>
      {profiles.map((item) => <div className="admin-user" key={item.id}>
        <div><b>{item.display_name ?? `@${item.username}`}</b><small>{item.id}</small></div>
        <div className="user-admin-controls">
          {item.role === "OWNER" ? <span className="role-badge">OWNER · защищённый</span> : <>
            <select value={item.role} disabled={role !== "OWNER" || busyId === item.id} onChange={(event) => void changeRole(item.id, event.target.value as UserRole)} aria-label={`Роль пользователя ${item.display_name}`}>
              <option value="USER">USER</option><option value="ADMIN">ADMIN</option>
            </select>
            <button className="button secondary" disabled={busyId === item.id} onClick={() => void toggleSuspension(item.id)}>{blockedIds.has(item.id) ? "Разблокировать" : "Заблокировать"}</button>
          </>}
        </div>
      </div>)}
      {!profiles.length && <p className="muted">Загрузка пользователей или нет доступных записей.</p>}
    </div>
    <div className="panel admin-panel">
      <div className="section-heading"><div><h2>Управление играми</h2><p className="muted">Публиковать и снимать игры с публикации.</p></div><span className="role-badge">{managedGames.length}</span></div>
      {managedGames.map((game) => <div className="admin-user" key={game.id}>
        <div><b>{game.title}</b><small>{game.owner_id} · {game.published ? "Опубликована" : "Черновик"}</small></div>
        <button
          className="button secondary"
          disabled={busyId === game.id}
          onClick={() => void toggleGamePublication(game.id, !game.published)}
        >
          {game.published ? "Снять с публикации" : "Опубликовать"}
        </button>
      </div>)}
      {!managedGames.length && <p className="muted">Игры не найдены.</p>}
    </div>
    {role === "OWNER" && <div className="panel admin-panel">
      <div className="section-heading"><div><h2>UGC модерация</h2><p className="muted">Пользовательские модели не активны до одобрения OWNER.</p></div><span className="role-badge">{pendingItems.length} ожидают</span></div>
      {pendingItems.map((item) => <div className="admin-user" key={item.id}>
        <div><b>{item.name}</b><small>{item.description || "Без описания"} · автор {item.creator_id}</small><small>{item.category} · {item.price_playtime} PlayTime</small></div>
        <div className="moderation-actions">
          <button className="button secondary" disabled={busyId === item.id} onClick={() => void moderateItem(item.id, "rejected")}>Отклонить</button>
          <button className="button primary" disabled={busyId === item.id} onClick={() => void moderateItem(item.id, "approved")}>Одобрить</button>
        </div>
      </div>)}
      {!pendingItems.length && <p className="muted">Нет моделей на модерации.</p>}
    </div>}
  </section>;
}

export default App;
