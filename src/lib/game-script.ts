import type { GameMode, SceneObject, ScriptLanguage } from "./supabase";

export interface ScriptOutput {
  level: "log" | "warn" | "error" | "info";
  text: string;
  line?: number;
}

interface ScriptResult {
  objects: SceneObject[];
  background: string;
  output: ScriptOutput[];
}

interface WorkerResponse {
  id: number;
  result?: Omit<ScriptResult, "output">;
  output?: ScriptOutput[];
  error?: string;
  line?: number;
}

export class GameScriptExecutionError extends Error {
  constructor(
    message: string,
    readonly output: ScriptOutput[],
    readonly lineNumber?: number,
  ) {
    super(message);
    this.name = "GameScriptExecutionError";
  }
}

let nextRequestId = 0;

export function runGameScript(
  source: string,
  language: Exclude<ScriptLanguage, "blocks">,
  mode: GameMode,
  signal?: AbortSignal,
): Promise<ScriptResult> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Script execution stopped.", "AbortError"));
      return;
    }

    const worker = new Worker(new URL("./game-script-worker.js", import.meta.url), { type: "module" });
    const id = ++nextRequestId;
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      signal?.removeEventListener("abort", onAbort);
      worker.terminate();
      callback();
    };
    const timeout = window.setTimeout(() => {
      finish(() => reject(new GameScriptExecutionError("Время выполнения скрипта превышено (2 секунды).", [])));
    }, 2_000);
    const onAbort = () => {
      finish(() => reject(new DOMException("Script execution stopped.", "AbortError")));
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
      if (event.data.id !== id) return;
      finish(() => {
        const output = event.data.output ?? [];
        if (event.data.error) {
          reject(new GameScriptExecutionError(event.data.error, output, event.data.line));
        } else if (event.data.result) {
          resolve({ ...event.data.result, output });
        } else {
          reject(new GameScriptExecutionError("Скрипт вернул некорректный результат.", output));
        }
      });
    });

    worker.addEventListener("error", (event) => {
      finish(() => reject(new GameScriptExecutionError(event.message || "Не удалось запустить изолированный runtime скриптов.", [])));
    });

    worker.postMessage({ id, source, language, mode });
  });
}
