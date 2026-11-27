import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase =
  supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: true,
        },
      })
    : null;

export type UserRole = "OWNER" | "ADMIN" | "CREATOR" | "USER";

export interface Profile {
  id: string;
  display_name: string | null;
  username: string;
  username_changed_at: string | null;
  character_name: string | null;
  role: UserRole;
  created_at: string;
  language_preference: "auto" | "ru" | "uk" | "en" | "pl" | "de" | "fr" | "es" | "pt" | "tr" | "ja" | "ko" | "zh";
  theme: string;
  background_settings: Record<string, unknown>;
  last_seen_at: string | null;
}

export interface PlatformSummary {
  account_created_at: string;
  account_age_days: number;
  playtime_balance: number;
  total_seconds: number;
  game_visits: number;
  created_games: number;
  inventory_count: number;
  favorite_game: string | null;
  daily_streak: number;
  last_claim_date: string | null;
  milestones: number[];
}

export interface UGCItem {
  id: string;
  creator_id: string | null;
  name: string;
  description: string;
  category: ToolboxCategory | "Shirts" | "Pants" | "T-Shirts" | "Layered Clothing" | "Jackets" | "Hoodies" | "Shoes" | "Hair" | "Hats" | "Faces" | "Glasses" | "Accessories" | "Back Accessories" | "Shoulder Accessories" | "Neck Accessories" | "Animations" | "Emotes" | "Bundles" | "Skins" | "Effects" | "Models";
  rarity: "Common" | "Uncommon" | "Rare" | "Epic" | "Legendary";
  price_playtime: number;
  preview_url: string | null;
  moderation_status: "pending" | "approved" | "rejected" | "removed";
  published_at: string | null;
}

export interface InventoryEntry {
  id: string;
  item_id: string;
  acquired_from: "purchase" | "daily_reward" | "admin" | "migration";
  acquired_at: string;
}

export interface DailyReward {
  reward_code: string;
  day_number: number | null;
  streak_days: number | null;
  title: string;
  description: string;
  playtime_amount: number;
  item_id: string | null;
}

export interface Game {
  id: string;
  owner_id: string;
  title: string;
  description: string;
  scene_data: {
    mode?: GameMode;
    objects?: SceneObject[];
    script_language?: ScriptLanguage;
    script_code?: string;
    scripts?: {
      lua?: string;
      python?: string;
      javascript?: string;
    };
    block_workspace?: { [key: string]: unknown };
    groups?: SceneGroup[];
    toolbox_models?: ToolboxModel[];
    background?: string;
  };
  cover_url: string | null;
  visibility: "public" | "unlisted" | "private";
  published: boolean;
  created_at: string;
}

export type GameMode = "2d" | "3d";
export type ScriptLanguage = "lua" | "python" | "javascript" | "blocks";

export type SceneObjectType =
  | "box" | "sphere" | "cylinder" | "wedge" | "corner_wedge" | "plane"
  | "cone" | "torus" | "capsule" | "pyramid" | "spawn";

export interface SceneObject {
  id?: string;
  name?: string;
  type: SceneObjectType;
  position: [number, number, number];
  rotation?: [number, number, number];
  size?: [number, number, number];
  color: string;
  material?: MaterialName;
  transparency?: number;
  reflectance?: number;
  anchored?: boolean;
  collision?: boolean;
  visible?: boolean;
  parentId?: string;
  textureScale?: [number, number];
}

export type MaterialName =
  | "Plastic" | "Smooth Plastic" | "Wood" | "Metal" | "Concrete" | "Glass"
  | "Neon" | "Grass" | "Sand" | "Brick" | "Marble" | "Ice" | "Fabric";

export interface SceneGroup {
  id: string;
  name: string;
  parentId?: string;
  objectIds: string[];
}

export interface ToolboxModel {
  id: string;
  name: string;
  author: string;
  description: string;
  category: ToolboxCategory;
  previewUrl?: string;
  publishedAt: string;
  uses: number;
  favorite?: boolean;
  objects: SceneObject[];
}

export type ToolboxCategory =
  | "Buildings" | "Houses" | "Vehicles" | "Characters" | "Nature" | "Trees"
  | "Weapons" | "Furniture" | "Decorations" | "Tools" | "Props" | "Effects";

export interface Achievement {
  id: string;
  title: string;
  description: string;
}
