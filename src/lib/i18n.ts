export const supportedLanguages = ["ru", "uk", "en", "pl", "de", "fr", "es", "pt", "tr", "ja", "ko", "zh"] as const;
export type SupportedLanguage = typeof supportedLanguages[number];
export type LanguagePreference = "auto" | SupportedLanguage;

export const languageLabels: Record<SupportedLanguage, string> = {
  ru: "Русский",
  uk: "Українська",
  en: "English",
  pl: "Polski",
  de: "Deutsch",
  fr: "Français",
  es: "Español",
  pt: "Português",
  tr: "Türkçe",
  ja: "日本語",
  ko: "한국어",
  zh: "中文",
};

const keys = [
  "loading", "nav.discover", "nav.create", "nav.profile", "nav.settings", "nav.admin", "nav.owner",
  "nav.signOut", "settings.title", "settings.language", "settings.auto", "settings.security",
  "settings.sessions", "settings.current", "settings.lastSignIn", "settings.device",
  "settings.expires", "settings.endCurrent", "settings.endOthers", "settings.limitations",
  "settings.saved", "accounts.title", "accounts.current", "accounts.add", "accounts.switch",
  "accounts.remove", "accounts.noSaved", "auth.welcome", "auth.tagline", "auth.subtitle",
  "auth.signIn", "auth.signUp", "auth.createAccount", "auth.displayName", "auth.email",
  "auth.password", "auth.noAccount", "auth.haveAccount", "auth.wait", "auth.confirmEmail",
  "discover.eyebrow", "discover.title", "discover.subtitle", "discover.create", "discover.community",
  "discover.openWorlds", "discover.emptyTitle", "discover.emptySubtitle", "discover.firstWorld",
] as const;
type MessageKey = typeof keys[number];

const english: Record<MessageKey, string> = {
  loading: "Loading GameWorld…",
  "nav.discover": "Discover", "nav.create": "Create", "nav.profile": "Profile", "nav.settings": "Settings",
  "nav.admin": "Admin", "nav.owner": "OWNER Console", "nav.signOut": "Sign out",
  "settings.title": "Settings", "settings.language": "Language", "settings.auto": "Auto (System Language)",
  "settings.security": "Security", "settings.sessions": "Active Sessions", "settings.current": "Current Session",
  "settings.lastSignIn": "Last sign-in", "settings.device": "This device and browser", "settings.expires": "Session expires",
  "settings.endCurrent": "Sign out this account", "settings.endOthers": "Sign out all other sessions",
  "settings.limitations": "Supabase Auth does not expose a list of individual devices or revoke one remote session at a time. “Sign out all other sessions” revokes the other refresh sessions; access tokens may remain valid until expiry.",
  "settings.saved": "Language preference saved.", "accounts.title": "Account Switcher", "accounts.current": "Current account",
  "accounts.add": "Add another account", "accounts.switch": "Sign in as", "accounts.remove": "Remove saved account",
  "accounts.noSaved": "No other saved accounts on this device.",
  "auth.welcome": "Welcome back", "auth.tagline": "YOUR GAME UNIVERSE", "auth.subtitle": "Build worlds. Bring them to life.",
  "auth.signIn": "Sign in to GameWorld", "auth.signUp": "Start a new adventure", "auth.createAccount": "Create account",
  "auth.displayName": "Player name", "auth.email": "Email", "auth.password": "Password",
  "auth.noAccount": "New to GameWorld?", "auth.haveAccount": "Already have an account?", "auth.wait": "Please wait…",
  "auth.confirmEmail": "Check your email and confirm your address to sign in.",
  "discover.eyebrow": "COMMUNITY WORLDS", "discover.title": "What will we play today?",
  "discover.subtitle": "Explore worlds from creators or build your own.", "discover.create": "＋ Create a game",
  "discover.community": "FROM THE COMMUNITY", "discover.openWorlds": "Open worlds",
  "discover.emptyTitle": "It’s quiet here", "discover.emptySubtitle": "Create the first game and publish it for the community.",
  "discover.firstWorld": "Create the first world",
};

const overrides: Partial<Record<SupportedLanguage, Partial<Record<MessageKey, string>>>> = {
  ru: {
    loading: "Загружаем GameWorld…", "nav.discover": "Обзор", "nav.create": "Создать", "nav.profile": "Профиль",
    "nav.settings": "Настройки", "nav.admin": "Админ", "nav.owner": "Панель OWNER", "nav.signOut": "Выйти",
    "settings.title": "Настройки", "settings.language": "Язык", "settings.auto": "Авто (язык системы)",
    "settings.security": "Безопасность", "settings.sessions": "Активные сеансы", "settings.current": "Текущий сеанс",
    "settings.lastSignIn": "Последний вход", "settings.device": "Это устройство и браузер", "settings.expires": "Сеанс истекает",
    "settings.endCurrent": "Выйти из аккаунта", "settings.endOthers": "Завершить остальные сеансы",
    "settings.limitations": "Supabase Auth не предоставляет список отдельных устройств и отзыв одной удалённой сессии. Команда завершения других сессий отзывает их refresh-сессии; access-токены могут действовать до истечения срока.",
    "settings.saved": "Язык сохранён.", "accounts.title": "Переключение аккаунтов", "accounts.current": "Текущий аккаунт",
    "accounts.add": "Добавить аккаунт", "accounts.switch": "Войти как", "accounts.remove": "Удалить сохранённый аккаунт",
    "accounts.noSaved": "На этом устройстве нет других сохранённых аккаунтов.",
    "auth.welcome": "С возвращением", "auth.tagline": "ТВОЯ ВСЕЛЕННАЯ ИГР", "auth.subtitle": "Создавай миры. Давай им жизнь.",
    "auth.signIn": "Войти в GameWorld", "auth.signUp": "Новое приключение", "auth.createAccount": "Создать аккаунт",
    "auth.displayName": "Имя в игре", "auth.email": "Email", "auth.password": "Пароль",
    "auth.noAccount": "Нет аккаунта?", "auth.haveAccount": "Уже зарегистрированы?", "auth.wait": "Подождите…",
    "auth.confirmEmail": "Проверьте почту и подтвердите адрес, чтобы войти.",
    "discover.eyebrow": "МИРЫ СООБЩЕСТВА", "discover.title": "Во что сыграем сегодня?",
    "discover.subtitle": "Исследуй миры авторов или создай собственный.", "discover.create": "＋ Создать игру",
    "discover.community": "ИЗ СООБЩЕСТВА", "discover.openWorlds": "Открытые миры",
    "discover.emptyTitle": "Здесь пока тихо", "discover.emptySubtitle": "Создай первую игру и опубликуй её для сообщества.",
    "discover.firstWorld": "Создать первый мир",
  },
  uk: {
    "nav.discover": "Огляд", "nav.create": "Створити", "nav.profile": "Профіль", "nav.settings": "Налаштування",
    "nav.admin": "Адмін", "nav.signOut": "Вийти", "settings.title": "Налаштування", "settings.language": "Мова",
    "settings.auto": "Авто (мова системи)", "settings.security": "Безпека", "settings.sessions": "Активні сеанси",
    "settings.current": "Поточний сеанс", "settings.endCurrent": "Вийти з акаунта", "settings.endOthers": "Завершити інші сеанси",
    "settings.saved": "Мову збережено.", "accounts.title": "Перемикач акаунтів", "accounts.add": "Додати акаунт",
    "accounts.switch": "Увійти як", "accounts.remove": "Видалити збережений акаунт",
    "auth.welcome": "З поверненням", "auth.tagline": "ТВІЙ ІГРОВИЙ ВСЕСВІТ", "auth.subtitle": "Створюй світи. Оживляй їх.",
    "auth.signIn": "Увійти в GameWorld", "auth.createAccount": "Створити акаунт", "auth.email": "Електронна пошта",
    "auth.password": "Пароль", "auth.noAccount": "Ще не маєш акаунта?", "auth.haveAccount": "Вже маєш акаунт?",
    "discover.eyebrow": "СВІТИ СПІЛЬНОТИ", "discover.title": "У що зіграємо сьогодні?",
    "discover.subtitle": "Досліджуй світи авторів або створи власний.", "discover.create": "＋ Створити гру",
    "discover.openWorlds": "Відкриті світи", "discover.emptyTitle": "Тут поки тихо",
  },
  pl: {
    "nav.discover": "Odkrywaj", "nav.create": "Utwórz", "nav.profile": "Profil", "nav.settings": "Ustawienia",
    "nav.admin": "Administracja", "nav.signOut": "Wyloguj", "settings.title": "Ustawienia", "settings.language": "Język",
    "settings.auto": "Automatycznie (język systemu)", "settings.security": "Bezpieczeństwo", "settings.sessions": "Aktywne sesje",
    "settings.current": "Bieżąca sesja", "settings.endCurrent": "Wyloguj z konta", "settings.endOthers": "Zakończ pozostałe sesje",
    "settings.saved": "Zapisano język.", "accounts.title": "Przełączanie kont", "accounts.add": "Dodaj konto",
    "accounts.switch": "Zaloguj jako", "accounts.remove": "Usuń zapisane konto",
    "auth.welcome": "Witaj ponownie", "auth.tagline": "TWÓJ ŚWIAT GIER", "auth.subtitle": "Twórz światy. Ożywiaj je.",
    "auth.signIn": "Zaloguj się do GameWorld", "auth.createAccount": "Utwórz konto", "auth.email": "E-mail",
    "auth.password": "Hasło", "auth.noAccount": "Nie masz konta?", "auth.haveAccount": "Masz już konto?",
    "discover.eyebrow": "ŚWIATY SPOŁECZNOŚCI", "discover.title": "W co dziś zagramy?",
    "discover.subtitle": "Odkrywaj światy twórców lub stwórz własny.", "discover.create": "＋ Utwórz grę",
    "discover.openWorlds": "Otwarte światy", "discover.emptyTitle": "Jest tu cicho",
  },
  de: {
    "nav.discover": "Entdecken", "nav.create": "Erstellen", "nav.profile": "Profil", "nav.settings": "Einstellungen",
    "nav.admin": "Admin", "nav.signOut": "Abmelden", "settings.title": "Einstellungen", "settings.language": "Sprache",
    "settings.auto": "Automatisch (Systemsprache)", "settings.security": "Sicherheit", "settings.sessions": "Aktive Sitzungen",
    "settings.current": "Aktuelle Sitzung", "settings.endCurrent": "Von diesem Konto abmelden", "settings.endOthers": "Andere Sitzungen beenden",
    "settings.saved": "Spracheinstellung gespeichert.", "accounts.title": "Kontowechsel", "accounts.add": "Weiteres Konto hinzufügen",
    "accounts.switch": "Anmelden als", "accounts.remove": "Gespeichertes Konto entfernen",
    "auth.welcome": "Willkommen zurück", "auth.tagline": "DEIN SPIELE-UNIVERSUM", "auth.subtitle": "Erschaffe Welten. Erwecke sie zum Leben.",
    "auth.signIn": "Bei GameWorld anmelden", "auth.createAccount": "Konto erstellen", "auth.email": "E-Mail",
    "auth.password": "Passwort", "auth.noAccount": "Noch kein Konto?", "auth.haveAccount": "Schon ein Konto?",
    "discover.eyebrow": "WELTEN DER COMMUNITY", "discover.title": "Was spielen wir heute?",
    "discover.subtitle": "Entdecke Welten oder erschaffe deine eigene.", "discover.create": "＋ Spiel erstellen",
    "discover.openWorlds": "Offene Welten", "discover.emptyTitle": "Hier ist es noch ruhig",
  },
  fr: {
    "nav.discover": "Découvrir", "nav.create": "Créer", "nav.profile": "Profil", "nav.settings": "Paramètres",
    "nav.admin": "Admin", "nav.signOut": "Déconnexion", "settings.title": "Paramètres", "settings.language": "Langue",
    "settings.auto": "Auto (langue du système)", "settings.security": "Sécurité", "settings.sessions": "Sessions actives",
    "settings.current": "Session actuelle", "settings.endCurrent": "Déconnecter ce compte", "settings.endOthers": "Terminer les autres sessions",
    "settings.saved": "Préférence linguistique enregistrée.", "accounts.title": "Changer de compte", "accounts.add": "Ajouter un compte",
    "accounts.switch": "Se connecter en tant que", "accounts.remove": "Supprimer le compte enregistré",
    "auth.welcome": "Ravi de vous revoir", "auth.tagline": "VOTRE UNIVERS DE JEU", "auth.subtitle": "Créez des mondes. Donnez-leur vie.",
    "auth.signIn": "Se connecter à GameWorld", "auth.createAccount": "Créer un compte", "auth.email": "E-mail",
    "auth.password": "Mot de passe", "auth.noAccount": "Pas encore de compte ?", "auth.haveAccount": "Déjà un compte ?",
    "discover.eyebrow": "MONDES DE LA COMMUNAUTÉ", "discover.title": "À quoi joue-t-on aujourd’hui ?",
    "discover.subtitle": "Explorez les mondes des créateurs ou créez le vôtre.", "discover.create": "＋ Créer un jeu",
    "discover.openWorlds": "Mondes ouverts", "discover.emptyTitle": "C’est encore calme ici",
  },
  es: {
    "nav.discover": "Explorar", "nav.create": "Crear", "nav.profile": "Perfil", "nav.settings": "Ajustes",
    "nav.admin": "Administración", "nav.signOut": "Cerrar sesión", "settings.title": "Ajustes", "settings.language": "Idioma",
    "settings.auto": "Automático (idioma del sistema)", "settings.security": "Seguridad", "settings.sessions": "Sesiones activas",
    "settings.current": "Sesión actual", "settings.endCurrent": "Cerrar esta cuenta", "settings.endOthers": "Cerrar las demás sesiones",
    "settings.saved": "Preferencia de idioma guardada.", "accounts.title": "Cambiar de cuenta", "accounts.add": "Añadir otra cuenta",
    "accounts.switch": "Iniciar sesión como", "accounts.remove": "Eliminar cuenta guardada",
    "auth.welcome": "Te damos la bienvenida", "auth.tagline": "TU UNIVERSO DE JUEGOS", "auth.subtitle": "Crea mundos. Dales vida.",
    "auth.signIn": "Iniciar sesión en GameWorld", "auth.createAccount": "Crear cuenta", "auth.email": "Correo electrónico",
    "auth.password": "Contraseña", "auth.noAccount": "¿No tienes cuenta?", "auth.haveAccount": "¿Ya tienes cuenta?",
    "discover.eyebrow": "MUNDOS DE LA COMUNIDAD", "discover.title": "¿A qué jugamos hoy?",
    "discover.subtitle": "Explora mundos o crea el tuyo.", "discover.create": "＋ Crear un juego",
    "discover.openWorlds": "Mundos abiertos", "discover.emptyTitle": "Aquí todavía está tranquilo",
  },
  pt: {
    "nav.discover": "Explorar", "nav.create": "Criar", "nav.profile": "Perfil", "nav.settings": "Configurações",
    "nav.admin": "Admin", "nav.signOut": "Sair", "settings.title": "Configurações", "settings.language": "Idioma",
    "settings.auto": "Automático (idioma do sistema)", "settings.security": "Segurança", "settings.sessions": "Sessões ativas",
    "settings.current": "Sessão atual", "settings.endCurrent": "Sair desta conta", "settings.endOthers": "Encerrar outras sessões",
    "settings.saved": "Idioma salvo.", "accounts.title": "Alternar conta", "accounts.add": "Adicionar outra conta",
    "accounts.switch": "Entrar como", "accounts.remove": "Remover conta salva",
    "auth.welcome": "Boas-vindas de volta", "auth.tagline": "SEU UNIVERSO DE JOGOS", "auth.subtitle": "Crie mundos. Dê vida a eles.",
    "auth.signIn": "Entrar no GameWorld", "auth.createAccount": "Criar conta", "auth.email": "E-mail",
    "auth.password": "Senha", "auth.noAccount": "Não tem uma conta?", "auth.haveAccount": "Já tem uma conta?",
    "discover.eyebrow": "MUNDOS DA COMUNIDADE", "discover.title": "O que vamos jogar hoje?",
    "discover.subtitle": "Explore mundos ou crie o seu.", "discover.create": "＋ Criar jogo",
    "discover.openWorlds": "Mundos abertos", "discover.emptyTitle": "Está tranquilo por aqui",
  },
  tr: {
    "nav.discover": "Keşfet", "nav.create": "Oluştur", "nav.profile": "Profil", "nav.settings": "Ayarlar",
    "nav.admin": "Yönetim", "nav.signOut": "Çıkış yap", "settings.title": "Ayarlar", "settings.language": "Dil",
    "settings.auto": "Otomatik (sistem dili)", "settings.security": "Güvenlik", "settings.sessions": "Etkin oturumlar",
    "settings.current": "Geçerli oturum", "settings.endCurrent": "Bu hesaptan çıkış yap", "settings.endOthers": "Diğer oturumları kapat",
    "settings.saved": "Dil tercihi kaydedildi.", "accounts.title": "Hesap değiştir", "accounts.add": "Başka hesap ekle",
    "accounts.switch": "Şu kullanıcı olarak giriş yap", "accounts.remove": "Kaydedilmiş hesabı kaldır",
    "auth.welcome": "Tekrar hoş geldin", "auth.tagline": "OYUN EVRENİN", "auth.subtitle": "Dünyalar kur. Onlara hayat ver.",
    "auth.signIn": "GameWorld'e giriş yap", "auth.createAccount": "Hesap oluştur", "auth.email": "E-posta",
    "auth.password": "Şifre", "auth.noAccount": "Hesabın yok mu?", "auth.haveAccount": "Zaten hesabın var mı?",
    "discover.eyebrow": "TOPLULUK DÜNYALARI", "discover.title": "Bugün ne oynayalım?",
    "discover.subtitle": "Dünyaları keşfet veya kendi dünyanı oluştur.", "discover.create": "＋ Oyun oluştur",
    "discover.openWorlds": "Açık dünyalar", "discover.emptyTitle": "Burası şimdilik sessiz",
  },
  ja: {
    "nav.discover": "見つける", "nav.create": "作成", "nav.profile": "プロフィール", "nav.settings": "設定",
    "nav.admin": "管理", "nav.signOut": "ログアウト", "settings.title": "設定", "settings.language": "言語",
    "settings.auto": "自動（システム言語）", "settings.security": "セキュリティ", "settings.sessions": "アクティブなセッション",
    "settings.current": "現在のセッション", "settings.endCurrent": "このアカウントからログアウト", "settings.endOthers": "他のセッションを終了",
    "settings.saved": "言語設定を保存しました。", "accounts.title": "アカウント切り替え", "accounts.add": "別のアカウントを追加",
    "accounts.switch": "このアカウントでログイン", "accounts.remove": "保存したアカウントを削除",
    "auth.welcome": "おかえりなさい", "auth.tagline": "あなたのゲーム世界", "auth.subtitle": "世界を作り、命を吹き込もう。",
    "auth.signIn": "GameWorldにログイン", "auth.createAccount": "アカウントを作成", "auth.email": "メールアドレス",
    "auth.password": "パスワード", "auth.noAccount": "アカウントをお持ちでないですか？", "auth.haveAccount": "すでにアカウントをお持ちですか？",
    "discover.eyebrow": "コミュニティの世界", "discover.title": "今日は何を遊ぼう？",
    "discover.subtitle": "クリエイターの世界を探索したり、自分の世界を作成したりできます。", "discover.create": "＋ ゲームを作成",
    "discover.openWorlds": "公開中の世界", "discover.emptyTitle": "ここはまだ静かです",
  },
  ko: {
    "nav.discover": "탐색", "nav.create": "만들기", "nav.profile": "프로필", "nav.settings": "설정",
    "nav.admin": "관리자", "nav.signOut": "로그아웃", "settings.title": "설정", "settings.language": "언어",
    "settings.auto": "자동 (시스템 언어)", "settings.security": "보안", "settings.sessions": "활성 세션",
    "settings.current": "현재 세션", "settings.endCurrent": "이 계정 로그아웃", "settings.endOthers": "다른 세션 모두 종료",
    "settings.saved": "언어 설정을 저장했습니다.", "accounts.title": "계정 전환", "accounts.add": "다른 계정 추가",
    "accounts.switch": "다음 계정으로 로그인", "accounts.remove": "저장된 계정 삭제",
    "auth.welcome": "다시 오신 것을 환영합니다", "auth.tagline": "나만의 게임 세계", "auth.subtitle": "세계를 만들고 생명을 불어넣으세요.",
    "auth.signIn": "GameWorld 로그인", "auth.createAccount": "계정 만들기", "auth.email": "이메일",
    "auth.password": "비밀번호", "auth.noAccount": "계정이 없으신가요?", "auth.haveAccount": "이미 계정이 있으신가요?",
    "discover.eyebrow": "커뮤니티 월드", "discover.title": "오늘은 무엇을 플레이할까요?",
    "discover.subtitle": "크리에이터의 세계를 탐험하거나 나만의 세계를 만드세요.", "discover.create": "＋ 게임 만들기",
    "discover.openWorlds": "공개 월드", "discover.emptyTitle": "아직 조용하네요",
  },
  zh: {
    "nav.discover": "发现", "nav.create": "创建", "nav.profile": "个人资料", "nav.settings": "设置",
    "nav.admin": "管理", "nav.signOut": "退出登录", "settings.title": "设置", "settings.language": "语言",
    "settings.auto": "自动（系统语言）", "settings.security": "安全", "settings.sessions": "活跃会话",
    "settings.current": "当前会话", "settings.endCurrent": "退出此账号", "settings.endOthers": "结束其他会话",
    "settings.saved": "语言偏好已保存。", "accounts.title": "切换账号", "accounts.add": "添加其他账号",
    "accounts.switch": "以此账号登录", "accounts.remove": "移除已保存的账号",
    "auth.welcome": "欢迎回来", "auth.tagline": "你的游戏宇宙", "auth.subtitle": "创造世界，让世界焕发生机。",
    "auth.signIn": "登录 GameWorld", "auth.createAccount": "创建账号", "auth.email": "电子邮箱",
    "auth.password": "密码", "auth.noAccount": "还没有账号？", "auth.haveAccount": "已经有账号？",
    "discover.eyebrow": "社区世界", "discover.title": "今天玩点什么？",
    "discover.subtitle": "探索创作者的世界，或打造属于自己的世界。", "discover.create": "＋ 创建游戏",
    "discover.openWorlds": "开放世界", "discover.emptyTitle": "这里暂时很安静",
  },
};

const settingsTranslations: Record<SupportedLanguage, Partial<Record<MessageKey, string>>> = {
  ru: {
    "settings.lastSignIn": "Последний вход", "settings.expires": "Сеанс истекает", "accounts.current": "Текущий аккаунт",
    "accounts.noSaved": "На этом устройстве нет других сохранённых аккаунтов.",
  },
  uk: {
    "settings.lastSignIn": "Останній вхід", "settings.expires": "Сеанс завершується", "settings.device": "Цей пристрій і браузер",
    "settings.limitations": "Supabase Auth не показує окремі пристрої та не відкликає одну віддалену сесію. Можна завершити всі інші сесії; access-токени можуть діяти до завершення строку.",
    "accounts.current": "Поточний акаунт", "accounts.noSaved": "На цьому пристрої немає інших збережених акаунтів.",
  },
  en: {
    "settings.device": "This device and browser",
    "settings.limitations": "Supabase Auth does not list individual devices or revoke one remote session at a time. You can end all other sessions; access tokens may remain valid until expiry.",
    "accounts.current": "Current account",
  },
  pl: {
    "settings.lastSignIn": "Ostatnie logowanie", "settings.expires": "Sesja wygasa", "settings.device": "To urządzenie i przeglądarka",
    "settings.limitations": "Supabase Auth nie udostępnia listy urządzeń ani nie pozwala odwołać pojedynczej zdalnej sesji. Możesz zakończyć wszystkie pozostałe sesje; tokeny dostępu mogą działać do wygaśnięcia.",
    "accounts.current": "Bieżące konto", "accounts.noSaved": "Brak innych zapisanych kont na tym urządzeniu.",
  },
  de: {
    "settings.lastSignIn": "Letzte Anmeldung", "settings.expires": "Sitzung läuft ab", "settings.device": "Dieses Gerät und dieser Browser",
    "settings.limitations": "Supabase Auth zeigt keine einzelnen Geräte an und kann keine einzelne Sitzung auf einem anderen Gerät widerrufen. Du kannst alle anderen Sitzungen beenden; Zugriffstoken können bis zum Ablauf gültig bleiben.",
    "accounts.current": "Aktuelles Konto", "accounts.noSaved": "Keine weiteren gespeicherten Konten auf diesem Gerät.",
  },
  fr: {
    "settings.lastSignIn": "Dernière connexion", "settings.expires": "Expiration de la session", "settings.device": "Cet appareil et ce navigateur",
    "settings.limitations": "Supabase Auth ne répertorie pas les appareils et ne permet pas de révoquer une seule session distante. Vous pouvez terminer toutes les autres sessions ; les jetons d’accès restent valides jusqu’à leur expiration.",
    "accounts.current": "Compte actuel", "accounts.noSaved": "Aucun autre compte enregistré sur cet appareil.",
  },
  es: {
    "settings.lastSignIn": "Último inicio de sesión", "settings.expires": "La sesión caduca", "settings.device": "Este dispositivo y navegador",
    "settings.limitations": "Supabase Auth no muestra dispositivos individuales ni permite revocar una única sesión remota. Puedes cerrar todas las demás sesiones; los tokens de acceso pueden seguir activos hasta que caduquen.",
    "accounts.current": "Cuenta actual", "accounts.noSaved": "No hay otras cuentas guardadas en este dispositivo.",
  },
  pt: {
    "settings.lastSignIn": "Último acesso", "settings.expires": "A sessão expira", "settings.device": "Este dispositivo e navegador",
    "settings.limitations": "O Supabase Auth não lista dispositivos individuais nem permite revogar uma sessão remota específica. Você pode encerrar todas as outras sessões; os tokens de acesso podem permanecer válidos até expirarem.",
    "accounts.current": "Conta atual", "accounts.noSaved": "Não há outras contas salvas neste dispositivo.",
  },
  tr: {
    "settings.lastSignIn": "Son giriş", "settings.expires": "Oturumun sona erme zamanı", "settings.device": "Bu cihaz ve tarayıcı",
    "settings.limitations": "Supabase Auth tek tek cihazları listelemez veya belirli bir uzak oturumu iptal etmez. Diğer tüm oturumları kapatabilirsiniz; erişim belirteçleri süreleri dolana kadar geçerli kalabilir.",
    "accounts.current": "Geçerli hesap", "accounts.noSaved": "Bu cihazda kayıtlı başka hesap yok.",
  },
  ja: {
    "settings.lastSignIn": "最終ログイン", "settings.expires": "セッションの有効期限", "settings.device": "このデバイスとブラウザー",
    "settings.limitations": "Supabase Authでは個別のデバイス一覧や、特定のリモートセッションだけを取り消す機能はありません。他のすべてのセッションは終了できます。アクセストークンは期限切れまで有効な場合があります。",
    "accounts.current": "現在のアカウント", "accounts.noSaved": "このデバイスに保存された他のアカウントはありません。",
  },
  ko: {
    "settings.lastSignIn": "마지막 로그인", "settings.expires": "세션 만료", "settings.device": "현재 기기 및 브라우저",
    "settings.limitations": "Supabase Auth는 기기별 세션 목록을 제공하거나 특정 원격 세션 하나만 취소할 수 없습니다. 다른 모든 세션을 종료할 수 있으며 액세스 토큰은 만료될 때까지 유효할 수 있습니다.",
    "accounts.current": "현재 계정", "accounts.noSaved": "이 기기에 저장된 다른 계정이 없습니다.",
  },
  zh: {
    "settings.lastSignIn": "上次登录", "settings.expires": "会话过期时间", "settings.device": "当前设备和浏览器",
    "settings.limitations": "Supabase Auth 不提供单个设备会话列表，也无法单独撤销某个远程会话。可以结束所有其他会话；访问令牌可能在到期前仍然有效。",
    "accounts.current": "当前账号", "accounts.noSaved": "此设备上没有其他已保存的账号。",
  },
};

export function resolveLanguage(preference: LanguagePreference): SupportedLanguage {
  if (preference !== "auto") return preference;
  const candidates = typeof navigator === "undefined" ? [] : [...(navigator.languages ?? []), navigator.language];
  for (const candidate of candidates) {
    const base = candidate.toLowerCase().split("-")[0] as SupportedLanguage;
    if (supportedLanguages.includes(base)) return base;
  }
  return "en";
}

export function isLanguagePreference(value: unknown): value is LanguagePreference {
  return value === "auto" || (typeof value === "string" && supportedLanguages.includes(value as SupportedLanguage));
}

export function translate(language: SupportedLanguage, key: MessageKey): string {
  return overrides[language]?.[key] ?? settingsTranslations[language][key] ?? english[key];
}

export type TranslationKey = MessageKey;
