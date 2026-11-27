import fengari from "fengari";
import Interpreter from "js-interpreter";
import Sk from "skulpt";

const MAX_SOURCE_LENGTH = 100_000;
const MAX_OBJECTS = 500;
const MAX_OUTPUT_LINES = 500;
const MAX_OUTPUT_LINE_LENGTH = 4_000;
const COLOR_PATTERN = /^#[\da-fA-F]{6}$/;

function validateColor(value) {
  if (typeof value !== "string" || !COLOR_PATTERN.test(value)) {
    throw new Error("Цвет должен быть в формате #RRGGBB.");
  }
  return value;
}

function validatePosition(values) {
  if (values.some((value) => typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 10_000)) {
    throw new Error("Координаты должны быть конечными числами от -10000 до 10000.");
  }
}

function createScene(mode) {
  const objects = [];
  const output = [];
  let background = "#171922";
  const log = (level, values) => {
    if (output.length >= MAX_OUTPUT_LINES) return;
    const text = values.map((value) => {
      if (typeof value === "string") return value;
      try {
        return JSON.stringify(value) ?? String(value);
      } catch {
        return String(value);
      }
    }).join(" ").slice(0, MAX_OUTPUT_LINE_LENGTH);
    output.push({ level, text });
  };
  const addObject = (kind, values, color) => {
    const expectedDimensions = mode === "2d" ? 2 : 3;
    if (values.length !== expectedDimensions) {
      throw new Error(mode === "2d" ? "В 2D используются две координаты." : "В 3D используются три координаты.");
    }
    validatePosition(values);
    if (objects.length >= MAX_OBJECTS) throw new Error(`В сцене может быть не более ${MAX_OBJECTS} объектов.`);
    objects.push({
      type: kind === "box" || kind === "rect" ? "box" : "sphere",
      position: mode === "2d" ? [values[0], 0, values[1]] : values,
      color: validateColor(color),
    });
  };
  const shape = (kind, expectedMode) => (...args) => {
    if (mode !== expectedMode) throw new Error(`${kind} доступен только в режиме ${expectedMode.toUpperCase()}.`);
    const values = args.slice(0, expectedMode === "2d" ? 2 : 3);
    addObject(kind, values, args[values.length]);
  };
  const setBackground = (color) => { background = validateColor(color); };
  const loadScene = (value) => {
    if (typeof value !== "string" || value.length > 90_000) {
      throw new Error("Сцена должна передаваться как JSON размером не более 90 КБ.");
    }
    let data;
    try {
      data = JSON.parse(value);
    } catch {
      throw new Error("Сцена содержит некорректный JSON.");
    }
    if (!data || typeof data !== "object" || !Array.isArray(data.objects) || data.objects.length > MAX_OBJECTS) {
      throw new Error(`Сцена должна содержать не более ${MAX_OBJECTS} объектов.`);
    }
    const nextBackground = validateColor(data.background);
    const allowedTypes = new Set(["box", "sphere", "cylinder", "wedge", "corner_wedge", "plane", "cone", "torus", "capsule", "pyramid", "spawn"]);
    const nextObjects = data.objects.map((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item) || !allowedTypes.has(item.type)) {
        throw new Error(`Сцена содержит неподдерживаемый объект №${index + 1}.`);
      }
      if (!Array.isArray(item.position) || item.position.length !== 3) {
        throw new Error(`У объекта №${index + 1} некорректные координаты.`);
      }
      validatePosition(item.position);
      const size = item.size ?? [1, 1, 1];
      if (!Array.isArray(size) || size.length !== 3 || size.some((value) =>
        typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 10_000)) {
        throw new Error(`У объекта №${index + 1} некорректный размер.`);
      }
      if (typeof item.name !== "string" || item.name.length > 80) {
        throw new Error(`У объекта №${index + 1} некорректное имя.`);
      }
      return {
        id: typeof item.id === "string" && item.id.length <= 80 ? item.id : undefined,
        name: item.name,
        type: item.type,
        position: item.position,
        size,
        color: validateColor(item.color),
        material: typeof item.material === "string" ? item.material : undefined,
        anchored: item.anchored !== false,
        collision: item.collision !== false,
        visible: item.visible !== false,
      };
    });
    scene.objects.splice(0, scene.objects.length, ...nextObjects);
    background = nextBackground;
  };
  const find = (name) => objects.find((item) => item.name === name || item.type === name) ?? null;
  return {
    objects,
    output,
    log,
    getResult: () => ({ objects, background }),
    api: {
      box: shape("box", "3d"),
      sphere: shape("sphere", "3d"),
      rect: shape("rect", "2d"),
      circle: shape("circle", "2d"),
      background: setBackground,
      loadScene,
      find,
      print: (...values) => log("log", values),
      warn: (...values) => log("warn", values),
      error: (...values) => log("error", values),
    },
  };
}

function runJavaScript(source, scene) {
  const interpreter = new Interpreter(source, (runtime, globalObject) => {
    const game = runtime.createObject(runtime.OBJECT);
    for (const [name, callback] of Object.entries(scene.api)) {
      runtime.setProperty(game, name, runtime.createNativeFunction((...args) => {
        const result = callback(...args.map((value) => runtime.pseudoToNative(value)));
        return runtime.nativeToPseudo(result);
      }));
    }
    const print = (level) => runtime.createNativeFunction((...args) => {
      scene.log(level, args.map((value) => runtime.pseudoToNative(value)));
    });
    const consoleObject = runtime.createObject(runtime.OBJECT);
    runtime.setProperty(consoleObject, "log", print("log"));
    runtime.setProperty(consoleObject, "warn", print("warn"));
    runtime.setProperty(consoleObject, "error", print("error"));
    runtime.setProperty(globalObject, "game", game);
    runtime.setProperty(globalObject, "GameWorld", game);
    // Keep saved scripts using the previous product API working.
    runtime.setProperty(globalObject, "GameVerse", game);
    runtime.setProperty(globalObject, "print", print("log"));
    runtime.setProperty(globalObject, "Print", print("log"));
    runtime.setProperty(globalObject, "console", consoleObject);
  });
  let steps = 0;
  while (interpreter.step()) {
    steps += 1;
    if (steps > 200_000) throw new Error("Превышен лимит выполнения JavaScript скрипта.");
  }
}

function runLua(source, scene) {
  const { lua, lauxlib, lualib, to_luastring } = fengari;
  const state = lauxlib.luaL_newstate();
  if (!state) throw new Error("Не удалось создать Lua runtime.");
  lualib.luaL_openlibs(state);
  for (const globalName of ["io", "os", "debug", "package", "require", "dofile", "loadfile", "load"]) {
    lua.lua_pushnil(state);
    lua.lua_setglobal(state, to_luastring(globalName));
  }
  const pushLogger = (globalName, level) => {
    lua.lua_pushjsfunction(state, (luaState) => {
      const count = lua.lua_gettop(luaState);
      const args = [];
      for (let index = 1; index <= count; index += 1) {
        const type = lua.lua_type(luaState, index);
        if (type === lua.LUA_TSTRING) args.push(lua.lua_tojsstring(luaState, index));
        else if (type === lua.LUA_TNUMBER) args.push(lua.lua_tonumber(luaState, index));
        else if (type === lua.LUA_TBOOLEAN) args.push(Boolean(lua.lua_toboolean(luaState, index)));
        else if (type === lua.LUA_TNIL) args.push("nil");
        else args.push(`[${lua.lua_typename(luaState, type)}]`);
      }
      scene.log(level, args);
      return 0;
    });
    lua.lua_setglobal(state, to_luastring(globalName));
  };
  pushLogger("print", "log");
  pushLogger("Print", "log");
  pushLogger("warn", "warn");
  pushLogger("Warn", "warn");
  lua.lua_createtable(state, 0, Object.keys(scene.api).length);
  for (const [name, callback] of Object.entries(scene.api)) {
    lua.lua_pushjsfunction(state, (luaState) => {
      const count = lua.lua_gettop(luaState);
      const args = [];
      for (let index = 1; index <= count; index += 1) {
        const type = lua.lua_type(luaState, index);
        args.push(type === lua.LUA_TSTRING
          ? lua.lua_tojsstring(luaState, index)
          : lua.lua_tonumber(luaState, index));
      }
      callback(...args);
      return 0;
    });
    lua.lua_setfield(state, -2, to_luastring(name));
    if (name === "find") {
      lua.lua_pushjsfunction(state, (luaState) => {
        const count = lua.lua_gettop(luaState);
        const query = lua.lua_type(luaState, count) === lua.LUA_TSTRING ? lua.lua_tojsstring(luaState, count) : "";
        const item = callback(query);
        if (!item) {
          lua.lua_pushnil(luaState);
          return 1;
        }
        lua.lua_createtable(luaState, 0, 3);
        lua.lua_pushnumber(luaState, item.position[0]);
        lua.lua_setfield(luaState, -2, to_luastring("x"));
        lua.lua_pushnumber(luaState, item.position[1]);
        lua.lua_setfield(luaState, -2, to_luastring("y"));
        lua.lua_pushnumber(luaState, item.position[2]);
        lua.lua_setfield(luaState, -2, to_luastring("z"));
        return 1;
      });
      lua.lua_setfield(state, -2, to_luastring("Find"));
    }
  }
  lua.lua_setglobal(state, to_luastring("game"));
  lua.lua_getglobal(state, to_luastring("game"));
  lua.lua_setglobal(state, to_luastring("workspace"));
  const loadStatus = lauxlib.luaL_loadstring(state, to_luastring(source));
  if (loadStatus !== lua.LUA_OK) throw new Error(lua.lua_tojsstring(state, -1));
  const runStatus = lua.lua_pcall(state, 0, lua.LUA_MULTRET, 0);
  if (runStatus !== lua.LUA_OK) throw new Error(lua.lua_tojsstring(state, -1));
}

async function runPython(source, scene) {
  const functions = ["box", "sphere", "rect", "circle", "background", "loadScene", "find"];
  for (const name of functions) {
    const callback = scene.api[name];
    Sk.builtins[name] = new Sk.builtin.func((...args) => {
      const result = callback(...args.map((value) => Sk.ffi.remapToJs(value)));
      if (name === "find") return Sk.ffi.remapToPy(result);
      return Sk.builtin.none.none$;
    });
  }
  const gameApi = new Sk.builtin.module();
  for (const [name, callback] of Object.entries(scene.api)) {
    gameApi.$d[name] = new Sk.builtin.func((...args) => {
      const result = callback(...args.map((value) => Sk.ffi.remapToJs(value)));
      return name === "find" ? Sk.ffi.remapToPy(result) : Sk.builtin.none.none$;
    });
  }
  Sk.builtins.game = gameApi;
  Sk.configure({
    __future__: Sk.python3,
    output: (text) => scene.log("log", [text]),
    read: (filename) => {
      const files = Sk.builtinFiles?.files;
      if (!files || !(filename in files)) throw new Error(`Не найден файл Python runtime: ${filename}`);
      return files[filename];
    },
    execLimit: 1000,
    yieldLimit: 10_000,
  });
  await Sk.misceval.asyncToPromise(() => Sk.importMainWithBody("<game>", false, source, true));
}

function findErrorLine(error) {
  if (typeof error?.lineno === "number") return error.lineno;
  if (typeof error?.lineNumber === "number") return error.lineNumber;
  const message = error instanceof Error ? error.message : String(error);
  const match = message.match(/(?:line\s+|:(\s*))(\d+)(?=[:\s])/i) ?? message.match(/:(\d+):/);
  const value = Number(match?.[2] ?? match?.[1]);
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

self.addEventListener("message", async (event) => {
  const { id, source, language, mode } = event.data ?? {};
  let scene;
  try {
    if (typeof source !== "string" || source.length > MAX_SOURCE_LENGTH) {
      throw new Error(`Скрипт должен содержать не более ${MAX_SOURCE_LENGTH} символов.`);
    }
    if (language !== "lua" && language !== "python" && language !== "javascript") {
      throw new Error("Неизвестный язык скрипта.");
    }
    if (mode !== "2d" && mode !== "3d") throw new Error("Неизвестный режим игры.");
    scene = createScene(mode);
    if (language === "lua") runLua(source, scene);
    else if (language === "python") await runPython(source, scene);
    else runJavaScript(source, scene);
    self.postMessage({ id, result: scene.getResult(), output: scene.output });
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : typeof error?.toString === "function" ? error.toString() : String(error);
    const line = findErrorLine(error);
    const output = scene?.output ?? [];
    self.postMessage({ id, error: message, line, output });
  }
});
