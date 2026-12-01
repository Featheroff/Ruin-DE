/*
 * Канал обновлений Ruin DE.
 *
 * Идея: приложение ничего не отправляет наружу — оно только спрашивает у GitHub,
 * есть ли релиз свежее, и по желанию пользователя качает сам файл программы.
 * Никакой статистики, никаких идентификаторов: запрос к api.github.com выглядит
 * как запрос любого читателя релизов.
 *
 * Шаги, каждый отдельно и каждый отменяемый:
 *   check     — список релизов (не только «latest»), своё решение, что свежее,
 *               кэш манифеста на сутки и ETag, чтобы не жечь лимит GitHub;
 *   pick      — выбрать конкретную версию из списка, в том числе старую;
 *   download  — asset в %LOCALAPPDATA%\RuinDE\update, потоково, с докачкой по Range
 *               и ретраями, с SHA-256 по digest GitHub (или по sidecar-файлу);
 *   apply     — cmd-скрипт ждёт выхода процесса, сохраняет .old и подменяет файл,
 *               затем запускает новый exe с теми же аргументами;
 *   rollback  — тот же подменщик, но двигает обратно Ruin-DE.exe.old.
 *
 * exe нельзя перезаписать самим собой на ходу — отсюда скрипт-подменщик.
 * Релиз может лежать и в zip (portable-сборка): тогда подменяется папка целиком.
 *
 * Сверка суммы честная, а не «по умолчанию ок»: если GitHub не отдал digest и рядом
 * нет .sha256, файл помечается как НЕ проверенный, и страница обязана сказать об этом
 * словами. Раньше пустой digest молча давал shaOk=true.
 *
 * Переменные окружения RUIN_UPDATE_API / RUIN_UPDATE_REPO перебивают канал —
 * на них держится живая проверка (--update) против локального сервера, чтобы
 * машину не проверяли релизом, которого ещё нет.
 */

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace RuinDE
{
    internal sealed class Release
    {
        public string tag = "";
        public string name = "";
        public string notes = "";
        public string page = "";
        public string published = "";
        public string asset = "";
        public string url = "";
        public string kind = "";          // exe | zip | tar
        public string sha = "";           // "sha256:<hex>" от GitHub, если отдали
        public string sidecar = "";       // адрес файла <asset>.sha256, если он лежит в релизе
        public long size;
        public bool prerelease;
        public bool draft;

        /// <summary>В кэш и в ответ странице релиз уезжает одним и тем же набором полей.</summary>
        public Dictionary<string, object> Map() => new()
        {
            ["tag"] = tag, ["name"] = name, ["page"] = page, ["published"] = published,
            ["asset"] = asset, ["url"] = url, ["kind"] = kind, ["sha"] = sha,
            ["sidecar"] = sidecar, ["size"] = size,
            ["prerelease"] = prerelease, ["draft"] = draft,
        };
    }

    /// <summary>Повторять бессмысленно: 404, 403, несовпавший размер — retries только тянут время.</summary>
    internal sealed class FatalDownload : Exception
    {
        public FatalDownload(string message) : base(message) { }
    }

    internal static class Updater
    {
        /// <summary>Своё репозиторий с релизами; подменяется настройкой страницы или окружением.</summary>
        public const string DefaultRepo = "Featheroff/Ruin-DE";

        /// <summary>Потолок asset: portable-сборка весит ~50 МБ, запас на будущее.</summary>
        private const long MaxBytes = 400L * 1024 * 1024;

        /// <summary>Сколько попыток у одной загрузки и сколько секунд молчания считается обрывом.</summary>
        private const int Attempts = 4;
        private static readonly TimeSpan Stall = TimeSpan.FromSeconds(30);

        /// <summary>Записей в списке релизов и в ответе странице (строка JSON не должна разрастаться).</summary>
        private const int PerPage = 25;
        private const int ShowList = 12;

        /// <summary>Столько часов тихая проверка может не ходить в сеть: GitHub даёт 60 запросов в час.</summary>
        public const double CacheHours = 24;

        /// <summary>Кэш старше недели показываем только как запасной вариант и обязательно помечаем.</summary>
        private const double CacheStaleHours = 24 * 7;

        private static readonly HttpClient Http = Make(TimeSpan.FromSeconds(120));

        /// <summary>
        /// Отдельный клиент для самого файла: у общего таймаут 120 секунд, и на медленном
        /// Wi-Fi 50-мегабайтный portable не укладывался в него ни при каких обстоятельствах.
        /// Здесь таймаута нет — вместо него пауза в 30 секунд без байт считается обрывом.
        /// </summary>
        private static readonly HttpClient HttpFile = Make(System.Threading.Timeout.InfiniteTimeSpan);

        // Состояние одного сеанса: страница переспрашивает его после перезагрузки вкладки.
        private static Release _last;
        private static readonly List<Release> _releases = new();
        private static string _repo = "";
        private static string _state = "idle";
        private static string _error = "";
        private static string _note = "";
        private static long _got, _total;
        private static int _pct;
        private static string _staged = "";
        private static string _stagedExe = "";
        private static string _stagedVersion = "";
        private static bool _shaOk;
        private static bool _shaChecked;
        private static string _shaMode = "";       // github | sidecar | none
        private static string _localSha = "";
        private static long _resumed;
        private static int _attempts;
        private static string _choice = "";        // тег, выбранный руками из списка
        private static string _etag = "";
        private static DateTime _checkedAt = DateTime.MinValue;
        private static bool _fromCache;
        private static bool _beta;
        private static DateTime _tick = DateTime.UtcNow;
        private static CancellationTokenSource _cts;

        /// <summary>Аргументы для перезапуска после подмены: только переданный jar, без флагов обновления.</summary>
        public static string ApplyArgs = "";

        public static string State => _state;
        public static string Page => _last?.page ?? "";
        public static Release Last => _last;
        public static string Error => _error;
        public static string Staged => _staged;
        public static string StagedExe => _stagedExe;
        public static bool ShaOk => _shaOk;
        public static bool ShaChecked => _shaChecked;
        public static string ShaMode => _shaMode;
        public static long Got => _got;
        public static int AttemptsDone => _attempts;
        public static long ResumedFrom => _resumed;
        public static List<Release> Releases => _releases;
        public static DateTime CheckedAt => _checkedAt;

        private static HttpClient Make(TimeSpan timeout)
        {
            var h = new HttpClient();
            h.Timeout = timeout;
            // GitHub отдаёт 403 без User-Agent — это не наш выбор, а правило API.
            h.DefaultRequestHeaders.UserAgent.ParseAdd("Ruin-DE");
            h.DefaultRequestHeaders.Accept.ParseAdd("application/vnd.github+json");
            return h;
        }

        public static string ExePath => Environment.ProcessPath ?? ApplicationPath();
        private static string ApplicationPath()
        {
            try { return Process.GetCurrentProcess().MainModule?.FileName ?? "Ruin-DE.exe"; }
            catch { return "Ruin-DE.exe"; }
        }

        public static string AppDir => Path.GetDirectoryName(ExePath) ?? "";
        public static string UpdateDir => Path.Combine(UserState.Dir, "update");
        private static string CacheFile => Path.Combine(UpdateDir, "check.json");
        private static string PendingFile => Path.Combine(UpdateDir, "pending.json");

        /// <summary>Адрес манифеста: окружение > репо из настройки > репо по умолчанию.</summary>
        public static string ApiFor(string repo)
        {
            string env = Environment.GetEnvironmentVariable("RUIN_UPDATE_API");
            if (!string.IsNullOrWhiteSpace(env)) return env.TrimEnd('/');
            string r = FirstNonEmpty(repo, Environment.GetEnvironmentVariable("RUIN_UPDATE_REPO"), DefaultRepo);
            return "https://api.github.com/repos/" + r.Trim().Trim('/');
        }

        public static string RepoFor(string repo)
        {
            string r = FirstNonEmpty(repo, Environment.GetEnvironmentVariable("RUIN_UPDATE_REPO"), DefaultRepo);
            return r.Trim().Trim('/');
        }

        private static string FirstNonEmpty(params string[] list)
        {
            foreach (var s in list) if (!string.IsNullOrWhiteSpace(s)) return s;
            return "";
        }

        /* ------------------------------------------------------------------ версии */

        /// <summary>
        /// «0.1.1 rev4», «0.2.1 rev Ready», «v0.2.0» и «v0.1.1-rev7» приводятся к (ядро, ревизия).
        /// Ревизия считается только когда ядра совпадают: тег 0.2.0 свежее 0.1.1 независимо от rev.
        /// С rev10 на rev Alpha ревизия перестала быть числом, поэтому стадия получает
        /// отрицательный номер: alpha &lt; beta &lt; rc &lt; ready, а ready — ровно ноль, как тег
        /// без стадии: «0.2.1 rev Ready» и «v0.2.1» — одна и та же сборка. Любая числовая ревизия
        /// (rev1, rev2, …) старше только внутри своего ядра и свежее нуля. Так честный тег
        /// v0.2.1 предлагается как обновление альфе того же ядра, а «rev Beta» свежее «rev Alpha» —
        /// прежнее сравнение молча дало бы ноль в обоих случаях.
        /// Дефис в теге («v0.1.1-rev7») — такой же разделитель, как пробел: GitHub-тег
        ///.slashes запрещает, поэтому релизы живут именно через дефис.
        /// </summary>
        public static (int[] core, int rev) ParseVer(string s)
        {
            var m = System.Text.RegularExpressions.Regex.Match(s ?? "", @"(\d+)\.(\d+)(?:\.(\d+))?");
            int[] core = { 0, 0, 0 };
            if (m.Success)
            {
                core[0] = Num(m.Groups[1].Value);
                core[1] = Num(m.Groups[2].Value);
                core[2] = m.Groups[3].Success ? Num(m.Groups[3].Value) : 0;
            }
            var rev = System.Text.RegularExpressions.Regex.Match(s ?? "", @"rev[ ._-]*(\d+)",
                System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            if (rev.Success) return (core, Num(rev.Groups[1].Value));
            var stage = System.Text.RegularExpressions.Regex.Match(s ?? "", @"rev[ ._-]*([A-Za-z]+)",
                System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            return (core, stage.Success ? StageNum(stage.Groups[1].Value) : 0);
        }

        /// <summary>Порядок именных стадий; незнакомое слово считаем самой ранней сборкой.
        /// ready = 0, то есть ровно то же, что тег без стадии: «0.2.1 rev Ready» и «v0.2.1» —
        /// одна сборка, и следующая числовая ревизия того же ядра будет свежее обеих.</summary>
        private static int StageNum(string name)
        {
            switch ((name ?? "").ToLowerInvariant())
            {
                case "alpha": return -3;
                case "beta": return -2;
                case "rc": return -1;
                case "ready": return 0;
                default: return -4;
            }
        }

        private static int Num(string s) { int.TryParse(s, out int v); return v; }

        /// <summary>&gt;0, если b свежее a: то, что нужно для «есть обновление».</summary>
        public static int Compare(string a, string b)
        {
            var (ca, ra) = ParseVer(a);
            var (cb, rb) = ParseVer(b);
            for (int i = 0; i < 3; i++)
            {
                if (cb[i] != ca[i]) return cb[i] - ca[i];
            }
            return rb - ra;
        }

        /* ------------------------------------------------------------------ проверка */

        /// <summary>
        /// Список релизов. beta — считать ли бета-релиз «доступным обновлением»
        /// (в списке он виден в любом случае); maxAgeHours — сколько часов результат
        /// считается достаточно свежим, чтобы вообще не ходить в сеть.
        /// </summary>
        public static async Task<object> CheckAsync(string repo, bool beta = false, double maxAgeHours = -1)
        {
            string api = ApiFor(repo);
            _repo = RepoFor(repo);
            _beta = beta;
            _choice = "";   // новый заход в сеть — ручная выборка версии больше не держится
            _error = "";
            _note = "";
            if (_releases.Count == 0) ReadCache(api);

            if (maxAgeHours > 0 && _releases.Count > 0 &&
                (DateTime.UtcNow - _checkedAt).TotalHours < maxAgeHours)
            {
                _fromCache = true;
                Resolve();
                _note = "без сети: результату " + Hours(_checkedAt) + " ч";
                Log.Write("обновления: кэш свежий (" + Hours(_checkedAt) + " ч), GitHub не трогали");
                return Snapshot(api);
            }

            _state = "checking";
            try
            {
                using var req = new HttpRequestMessage(HttpMethod.Get, api + "/releases?per_page=" + PerPage);
                if (!string.IsNullOrEmpty(_etag)) req.Headers.TryAddWithoutValidation("If-None-Match", _etag);
                using var resp = await Http.SendAsync(req);
                string body = await resp.Content.ReadAsStringAsync();

                if (resp.StatusCode == HttpStatusCode.NotModified && _releases.Count > 0)
                {
                    _fromCache = true;
                    Resolve();
                    _note = "GitHub: список не менялся";
                    Log.Write("обновления: 304 Not Modified — разбора не было");
                    return Snapshot(api);
                }
                if (!resp.IsSuccessStatusCode)
                {
                    _state = "error";
                    _error = StatusText(resp.StatusCode, RepoFor(repo));
                    Log.Write("обновления: " + _error + " (" + api + ")");
                    UseCacheIfAny(api);
                    return Snapshot(api);
                }

                var list = ParseList(JsonDocument.Parse(body).RootElement);
                if (list.Count == 0)
                {
                    _state = "error";
                    _error = "в " + RepoFor(repo) + " пока нет опубликованных релизов";
                    Log.Write("обновления: пустой список (" + api + ")");
                    UseCacheIfAny(api);
                    return Snapshot(api);
                }
                _releases.Clear();
                _releases.AddRange(list);
                // Raw-значение заголовка, а не EntityTagHeaderValue.Tag: .NET откусывает от
                // «W/"…"» префикс слабости, и обратно на GitHub улетает тег, которого там нет —
                // 304 никогда не наступает.
                _etag = Raw(resp, "ETag");
                _checkedAt = DateTime.UtcNow;
                _fromCache = false;
                WriteCache(api);
                Resolve();
                Log.Write($"обновления: {list.Count} релизов, самый свежий {_last?.tag} против {Host.Version} · {_state}");
            }
            catch (Exception ex)
            {
                _state = "error";
                _error = Friendly(ex, api);
                Log.Write("обновления: проверка упала — " + ex.Message);
                UseCacheIfAny(api);
            }
            return Snapshot(api);
            }

        /// <summary>Сырое значение заголовка: .NET режет у ETag префикс «W/», а сервер
        /// принимает обратно ровно то, что сам выдал.</summary>
        private static string Raw(HttpResponseMessage resp, string name)
        {
            try
            {
                if (resp.Headers.TryGetValues(name, out var vs))
                {
                    foreach (var v in vs) if (!string.IsNullOrWhiteSpace(v)) return v.Trim();
                }
            }
            catch { }
            return "";
        }

        /// <summary>
        /// Запасной вариант: сеть молчит, но кэш не старше недели. Показываем его и обязательно
        /// помечаем, чтобы «доступно 1.2.1» не выглядело свежей правдой, когда ему три дня.
        /// </summary>
        private static void UseCacheIfAny(string api)
        {
            if (_releases.Count == 0) ReadCache(api);
            if (_releases.Count == 0) return;
            double h = Hours(_checkedAt);
            if (h > CacheStaleHours) return;
            _fromCache = true;
            _note = "в сети ошибка, показан список " + (int)h + " ч давности";
        }

        private static double Hours(DateTime when)
        {
            if (when == DateTime.MinValue) return 9999;
            return Math.Max(0, (DateTime.UtcNow - when).TotalHours);
        }

        /// <summary>
        /// Тексты ошибок GitHub по-человечески. 403 без пояснения читается как «приложение
        /// сломалось», а на деле это лимит 60 запросов в час на адрес без токена.
        /// </summary>
        private static string StatusText(HttpStatusCode code, string repo)
        {
            int n = (int)code;
            if (n == 404) return "GitHub ответил 404 — в " + repo + " пока нет опубликованных релизов";
            if (n == 403 || n == 429)
                return "GitHub ограничил запросы с этого адреса (60 в час без токена) — попробуй через час";
            if (n == 401) return "GitHub просит авторизацию — канал обновлений читает только публичные релизы";
            if (n == 451) return "Релизы " + repo + " недоступны в вашем регионе (код 451)";
            return "GitHub ответил " + n + " " + code;
        }

        /// <summary>Разбор массива релизов; один элемент /releases/latest тоже проходит.</summary>
        public static List<Release> ParseList(JsonElement root)
        {
            var list = new List<Release>();
            if (root.ValueKind == JsonValueKind.Array)
            {
                foreach (var e in root.EnumerateArray())
                {
                    var r = ParseRelease(e);
                    if (!string.IsNullOrWhiteSpace(r.tag)) list.Add(r);
                }
            }
            else if (root.ValueKind == JsonValueKind.Object)
            {
                var r = ParseRelease(root);
                if (!string.IsNullOrWhiteSpace(r.tag)) list.Add(r);
            }
            return list;
        }

        /// <summary>
        /// Порядок «свежее сверху» без черновиков. Вынесено из Resolve: сравнение версий
        /// легко переворачивается знаком, поэтому самопроверка меряет его напрямую, без сети.
        /// </summary>
        public static List<Release> Sorted(IEnumerable<Release> src)
        {
            var list = new List<Release>(src ?? Enumerable.Empty<Release>());
            list.RemoveAll(r => r.draft || string.IsNullOrWhiteSpace(r.tag));
            // Знак брать НЕ надо: Compare(a,b) > 0 значит «b новее a», поэтому такой
            // компаратор уже расставляет список «свежее сверху». С минусом он переворачивался,
            // «самый свежий» оказывался самым старым, и state читался как latest.
            list.Sort((a, b) => Compare(a.tag, b.tag));
            return list;
        }

        /// <summary>
        /// Самый свежий подходящий релиз становится «доступным», остальные — историей.
        /// Порядок решает ParseVer/Compare, а не порядок в ответе GitHub: у них «latest»
        /// — это самый свежий НЕ бета-релиз, и prerelease-публикация в списке пропала бы.
        /// </summary>
        private static void Resolve()
        {
            var sorted = Sorted(_releases);
            _releases.Clear();
            _releases.AddRange(sorted);
            Release first = null;
            foreach (var r in _releases)
            {
                if (r.prerelease && !_beta) continue;
                first = r;
                break;
            }
            _last = first ?? (_releases.Count > 0 ? _releases[0] : null);
            if (string.IsNullOrEmpty(_choice) && _last != null)
                _state = Compare(Host.Version, _last.tag) > 0 ? "available" : "latest";
        }

        /// <summary>Разбор манифеста вынесен отдельно: его проверяет юнит-тест без сети.</summary>
        public static Release ParseRelease(JsonElement r)
        {
            var rel = new Release
            {
                tag = Str(r, "tag_name"),
                name = Str(r, "name"),
                notes = Cut(Str(r, "body"), 6000),
                page = Str(r, "html_url"),
                published = Str(r, "published_at"),
            };
            try { rel.prerelease = r.GetProperty("prerelease").GetBoolean(); } catch { rel.prerelease = false; }
            try { rel.draft = r.GetProperty("draft").GetBoolean(); } catch { rel.draft = false; }
            if (string.IsNullOrWhiteSpace(rel.tag)) rel.tag = Str(r, "name");
            if (r.TryGetProperty("assets", out var a) && a.ValueKind == JsonValueKind.Array)
            {
                var list = new List<JsonElement>();
                foreach (var item in a.EnumerateArray()) list.Add(item);
                JsonElement pick = default;
                bool found = false;
                // Сначала наш exe, потом любой exe, потом архив с окном (portable-сборка
                // кладёт папку), и только затем любой архив — чтобы из чужого релиза
                // не вытащить macOS-сборку.
                var want = new[] { @"^ruin-de.*\.exe$", @"\.exe$", @"win.*\.zip$", @"\.zip$" };
                if (!System.Runtime.InteropServices.RuntimeInformation.IsOSPlatform(
                        System.Runtime.InteropServices.OSPlatform.Windows))
                {
                    // Linux-сборке чужой exe ни запустить нечем, ни подменить себя им: ей нужен
                    // архив, в имени которого есть «linux». Без этой ветки релиз, где лежат оба
                    // файла, выглядел бы для неё как «обновления для Linux нет».
                    want = new[] { @"^ruin-de.*linux.*\.(tar\.gz|tgz|zip)$", @"linux.*\.(tar\.gz|tgz|zip)$" };
                }
                foreach (var w in want)
                {
                    foreach (var e in list)
                    {
                        string n = Str(e, "name");
                        if (System.Text.RegularExpressions.Regex.IsMatch(n, w,
                            System.Text.RegularExpressions.RegexOptions.IgnoreCase))
                        { pick = e; found = true; break; }
                    }
                    if (found) break;
                }
                if (!found && list.Count > 0) { pick = list[0]; found = true; }
                if (found)
                {
                    rel.asset = Str(pick, "name");
                    rel.url = Str(pick, "browser_download_url");
                    rel.sha = Str(pick, "digest");
                    try { rel.size = pick.GetProperty("size").GetInt64(); } catch { rel.size = 0; }
                    rel.kind = rel.asset.EndsWith(".zip", StringComparison.OrdinalIgnoreCase) ? "zip"
                        : rel.asset.EndsWith(".tar.gz", StringComparison.OrdinalIgnoreCase) ||
                          rel.asset.EndsWith(".tgz", StringComparison.OrdinalIgnoreCase) ? "tar" : "exe";
                    // digest есть не всегда (зеркало, старый asset, корпоративный прокси).
                    // Тогда рядом ищется файл <asset>.sha256 — его кладём сами в релиз.
                    if (string.IsNullOrWhiteSpace(rel.sha))
                    {
                        foreach (var e in list)
                        {
                            string n = Str(e, "name");
                            if (n.StartsWith(rel.asset + ".sha256", StringComparison.OrdinalIgnoreCase))
                            {
                                rel.sidecar = Str(e, "browser_download_url");
                                rel.sha = Str(e, "digest");
                                break;
                            }
                        }
                    }
                }
            }
            return rel;
        }

        /* ------------------------------------------------------------------ кэш манифеста */

        private static void WriteCache(string api)
        {
            try
            {
                Directory.CreateDirectory(UpdateDir);
                var rows = _releases.Take(ShowList).Select(r => r.Map()).ToList();
                File.WriteAllText(CacheFile, JsonSerializer.Serialize(new
                {
                    api, etag = _etag, checkedAt = _checkedAt.ToString("o"), beta = _beta, releases = rows,
                }), new UTF8Encoding(false));
            }
            catch (Exception ex) { Log.Write("обновления: кэш не записан — " + ex.Message); }
        }

        /// <summary>Кэш принадлежит каналу: кэш от api.github.com не должен отвечать стенду на 127.0.0.1.</summary>
        private static void ReadCache(string api)
        {
            try
            {
                if (!File.Exists(CacheFile)) return;
                using var doc = JsonDocument.Parse(File.ReadAllText(CacheFile));
                var root = doc.RootElement;
                if (Str(root, "api") != api) return;
                if (DateTime.TryParse(Str(root, "checkedAt"), out DateTime at)) _checkedAt = at.ToUniversalTime();
                _etag = Str(root, "etag");
                _releases.Clear();
                if (root.TryGetProperty("releases", out var arr) && arr.ValueKind == JsonValueKind.Array)
                {
                    foreach (var e in arr.EnumerateArray())
                    {
                        _releases.Add(new Release
                        {
                            tag = Str(e, "tag"), name = Str(e, "name"), page = Str(e, "page"),
                            published = Str(e, "published"), asset = Str(e, "asset"), url = Str(e, "url"),
                            kind = Str(e, "kind"), sha = Str(e, "sha"), sidecar = Str(e, "sidecar"),
                            size = Num64(e), prerelease = Bool(e, "prerelease"), draft = Bool(e, "draft"),
                        });
                    }
                }
                Resolve();
                Log.Write("обновления: кэш прочитан — " + _releases.Count + " релизов (" + Hours(_checkedAt) + " ч)");
            }
            catch (Exception ex) { Log.Write("обновления: кэш не прочитан — " + ex.Message); }
        }

        /* ------------------------------------------------------------------ выбор версии */

        /// <summary>
        /// «Ставить не самое свежее, а вот это» — нужно, когда последний релиз сломан
        /// и человеку нужен конкретный тег, а не когда приложение само решает.
        /// </summary>
        public static object Pick(string tag, string repo)
        {
            string api = ApiFor(repo);
            if (_releases.Count == 0) ReadCache(api);
            var want = _releases.FirstOrDefault(r => string.Equals(r.tag, (tag ?? "").Trim(),
                StringComparison.OrdinalIgnoreCase));
            if (want == null) return Fail("в списке нет версии " + tag + " — сначала проверьте обновления");
            _last = want;
            _choice = want.tag;
            _state = "available";
            _error = "";
            _note = Compare(Host.Version, want.tag) > 0 ? "версия свежее текущей" : "откат на " + want.tag;
            Log.Write("обновления: выбрана версия " + want.tag + " (" + want.asset + ")");
            return Snapshot(api);
        }

        /* ------------------------------------------------------------------ загрузка */

        public static async Task<object> DownloadAsync(Func<object, Task> send, string repo)
        {
            string api = ApiFor(repo);
            if (_last == null || string.IsNullOrWhiteSpace(_last.url))
            {
                _state = "error";
                _error = "сначала проверьте обновления";
                return Snapshot(api);
            }
            if (_state == "downloading") return Snapshot(api);

            Directory.CreateDirectory(UpdateDir);
            string target = Path.Combine(UpdateDir, Safe(_last.asset.Length > 0 ? _last.asset : "Ruin-DE.exe"));
            string tmp = target + ".part";
            _staged = ""; _stagedExe = ""; _stagedVersion = "";
            _shaOk = false; _shaChecked = false; _shaMode = ""; _localSha = "";
            _got = 0; _total = _last.size; _pct = 0; _resumed = 0; _attempts = 0;
            _state = "downloading"; _error = ""; _tick = DateTime.UtcNow;
            _cts = new CancellationTokenSource(TimeSpan.FromMinutes(20));

            try
            {
                long have = File.Exists(tmp) ? new FileInfo(tmp).Length : 0;
                if (have > MaxBytes) { try { File.Delete(tmp); } catch { } have = 0; }
                if (have > 0) { _resumed = have; _got = have; Log.Write("обновления: продолжаю с " + have + " Б"); }

                Exception fatal = null;
                for (int attempt = 0; attempt < Attempts; attempt++)
                {
                    _attempts = attempt + 1;
                    try
                    {
                        have = await FetchChunk(tmp, have, send);
                        break;
                    }
                    catch (FatalDownload fx) { fatal = fx; break; }
                    catch (OperationCanceledException) when (_cts.IsCancellationRequested) { throw; }
                    catch (Exception ex)
                    {
                        long now = File.Exists(tmp) ? new FileInfo(tmp).Length : 0;
                        Log.Write($"обновления: попытка {attempt + 1} — {ex.Message} (на диске {now} Б)");
                        if (attempt + 1 >= Attempts) throw;
                        have = now;
                        await Task.Delay(attempt == 0 ? 600 : 1800, _cts.Token);
                    }
                }
                if (fatal != null) throw fatal;

                long arrived = File.Exists(tmp) ? new FileInfo(tmp).Length : 0;
                if (arrived > MaxBytes) throw new FatalDownload("файл больше 400 МБ — скачивание остановлено");
                if (_last.size > 0 && arrived != _last.size)
                {
                    try { File.Delete(tmp); } catch { }
                    throw new FatalDownload($"размер не совпал с манифестом: ждали {_last.size} Б, пришло {arrived} Б");
                }

                // Потоки закрыты — только теперь файл можно хэшировать целиком и двигать:
                // пока FileStream открыт, Windows не отдаёт его ни move, ни delete.
                _localSha = HashFile(tmp);
                VerifyOrThrow(tmp);
                if (File.Exists(target)) File.Delete(target);
                File.Move(tmp, target);
                _staged = target;
                Log.Write($"обновления: скачан {Path.GetFileName(target)} ({arrived} Б) · sha256 {_localSha} · {_shaMode}");

                if (_last.kind == "zip")
                {
                    string dir = Path.Combine(UpdateDir, "staged");
                    try { if (Directory.Exists(dir)) Directory.Delete(dir, true); } catch { }
                    Directory.CreateDirectory(dir);
                    ZipFile.ExtractToDirectory(target, dir);
                    var exe = Directory.GetFiles(dir, "Ruin-DE.exe", SearchOption.AllDirectories)
                        .OrderBy(p => p.Length).FirstOrDefault();
                    if (exe == null)
                    {
                        _state = "error";
                        _error = "в архиве нет Ruin-DE.exe — не тот asset";
                        return Snapshot(api);
                    }
                    _stagedExe = exe;
                }
                else _stagedExe = target;

                _stagedVersion = ProductVersion(_stagedExe);
                if (!string.IsNullOrEmpty(_stagedVersion) && _stagedVersion == Host.Version)
                    _note = "в файле та же версия, что уже стоит — проверьте, какой asset в релизе";
                _pct = 100;
                _state = "ready";
            }
            catch (OperationCanceledException)
            {
                _state = "error"; _error = "скачивание отменено";
            }
            catch (FatalDownload fx)
            {
                _state = "error"; _error = fx.Message;
                Log.Write("обновления: " + fx.Message);
            }
            catch (Exception ex)
            {
                _state = "error"; _error = Friendly(ex, api);
                Log.Write("обновления: загрузка упала — " + ex.Message);
            }
            return Snapshot(api);
        }

        /// <summary>
        /// Одна попытка докачать: если на диске уже что-то лежит, просим остаток через Range.
        /// Сервер, который Range не понимает, честно ответит 200 — тогда начинаем заново,
        /// иначе мы дописали бы целый файл к хвосту и получили битый exe.
        /// </summary>
        private static async Task<long> FetchChunk(string tmp, long from, Func<object, Task> send)
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, _last.url);
            if (from > 0) req.Headers.Range = new RangeHeaderValue(from, null);
            using var resp = await HttpFile.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, _cts.Token);

            if (resp.StatusCode == HttpStatusCode.RequestedRangeNotSatisfiable)
            {
                // Наш офсет за концом файла: значит на сервере легла другая сборка.
                // Кусок удаляем и начинаем с нуля — иначе докачали бы мусор к старому.
                try { File.Delete(tmp); } catch { }
                throw new IOException("хвост не устроил сервер (416) — начинаю заново");
            }
            if (resp.StatusCode == HttpStatusCode.NotFound || resp.StatusCode == HttpStatusCode.Forbidden ||
                resp.StatusCode == HttpStatusCode.Unauthorized)
                throw new FatalDownload("скачивание: " + StatusText(resp.StatusCode, RepoFor("")));
            if (!resp.IsSuccessStatusCode)
                throw new IOException("скачивание: GitHub ответил " + (int)resp.StatusCode);

            bool append = resp.StatusCode == HttpStatusCode.PartialContent;
            // «Продолжил с куска» засчитываем только по 206: Range умеют игнорировать,
            // и тогда с нуля качается весь файл, а отчёт «resumed» врал бы о докачке.
            if (append) _resumed = Math.Max(_resumed, from);
            else if (from > 0) _resumed = 0;
            if (!append && from > 0) from = 0;   // Range проигнорировали: пишут целый файл, с начала
            long? len = resp.Content.Headers.ContentLength;
            if (len.HasValue && len.Value > 0) _total = from + len.Value;

            using (var net = await resp.Content.ReadAsStreamAsync(_cts.Token))
            using (var fs = new FileStream(tmp, append ? FileMode.Append : FileMode.Create,
                       FileAccess.Write, FileShare.None, 1 << 17))
            {
                if (!append) fs.SetLength(0);
                var buf = new byte[1 << 16];
                int read;
                long done = from;
                DateTime next = DateTime.MinValue, lastByte = DateTime.UtcNow;
                while ((read = await net.ReadAsync(buf, 0, buf.Length, _cts.Token)) > 0)
                {
                    await fs.WriteAsync(buf, 0, read, _cts.Token);
                    done += read;
                    lastByte = DateTime.UtcNow;
                    _got = done;
                    _pct = _total > 0 ? (int)Math.Min(99, done * 100 / _total) : 0;
                    if (DateTime.UtcNow >= next)
                    {
                        next = DateTime.UtcNow.AddMilliseconds(250);
                        double secs = Math.Max(0.001, (DateTime.UtcNow - _tick).TotalSeconds);
                        if (send != null)
                        {
                            await send(new
                            {
                                t = "upd", state = "downloading", tag = _last.tag, asset = _last.asset,
                                pct = _pct, got = done, total = _total, speed = (long)(done / secs),
                                attempts = _attempts, resumed = _resumed,
                            });
                        }
                    }
                    if (done > MaxBytes) throw new FatalDownload("файл больше 400 МБ — скачивание остановлено");
                    if (DateTime.UtcNow - lastByte > Stall) throw new IOException("нет данных " + (int)Stall.TotalSeconds + " с");
                }
                fs.Flush();
                return done;
            }
        }

        /// <summary>
        /// Сравнение суммы. Три исхода, и все три видно пользователю: сверили по digest GitHub,
        /// сверили по sidecar-файлу, сверять было нечем. Третьего пути «молча считаем, что ок»
        /// больше нет.
        /// </summary>
        private static void VerifyOrThrow(string tmp)
        {
            string want = Clean(_last.sha);
            if (string.IsNullOrEmpty(want) && !string.IsNullOrEmpty(_last.sidecar))
            {
                try
                {
                    string text = HttpFile.GetStringAsync(_last.sidecar, _cts.Token).GetAwaiter().GetResult();
                    var m = System.Text.RegularExpressions.Regex.Match(text ?? "", "[0-9a-fA-F]{64}");
                    if (m.Success) { want = m.Value.ToLowerInvariant(); _shaMode = "sidecar"; }
                }
                catch (Exception ex) { Log.Write("обновления: sidecar не прочитан — " + ex.Message); }
            }
            else if (!string.IsNullOrEmpty(want)) _shaMode = "github";

            if (string.IsNullOrEmpty(want))
            {
                _shaMode = "none";
                _shaChecked = false;
                _shaOk = false;
                _note = "сумму сверить было нечем: в релизе нет ни digest, ни .sha256";
                Log.Write("обновления: " + _note + " · sha256 файла " + _localSha);
                return;
            }
            _shaChecked = true;
            if (_shaMode == "") _shaMode = "github";
            if (want != _localSha)
            {
                _shaOk = false;
                try { File.Delete(tmp); } catch (Exception del) { _note = "кусок не удалён: " + del.Message; }
                throw new FatalDownload("SHA-256 не совпала: ждали " + want + ", получили " + _localSha);
            }
            _shaOk = true;
        }

        /// <summary>Хэш по файлу с диска: при докачке потоковый хэш уже не годится.</summary>
        private static string HashFile(string path)
        {
            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 17);
            using var sha = SHA256.Create();
            return Convert.ToHexString(sha.ComputeHash(fs)).ToLowerInvariant();
        }

        private static string ProductVersion(string file)
        {
            try
            {
                if (string.IsNullOrEmpty(file) || !File.Exists(file)) return "";
                return FileVersionInfo.GetVersionInfo(file).ProductVersion ?? "";
            }
            catch { return ""; }
        }

        public static object Cancel()
        {
            try { _cts?.Cancel(); } catch { }
            _state = "idle"; _error = "";
            return Snapshot("");
        }

        /* ------------------------------------------------------------------ установка */

        /// <summary>
        /// Пишет cmd-подменщик и запускает его. Сам процесс выходит сразу после ответа
        /// странице: скрипт ждёт, пока система отпустит exe, затем двигает файлы.
        /// Рядом кладётся pending.json — по нему следующий запуск понимает, что обновление
        /// действительно применилось, и предлагает откат.
        /// </summary>
        public static async Task<object> ApplyAsync(string extraArgs)
        {
            if (string.IsNullOrEmpty(_stagedExe) || !File.Exists(_stagedExe))
                return Fail("нечего устанавливать — сначала скачайте обновление");
            string exe = ExePath, dir = AppDir;
            if (!Directory.Exists(dir) || !File.Exists(exe))
                return Fail("не найден запущенный exe: " + exe);
            if (!CanWrite(dir))
                return Fail("папка " + dir + " закрыта на запись — скачанный файл лежит в " + UpdateDir);

            WritePending();
            string script = Path.Combine(UpdateDir, "apply.cmd");
            string args = (extraArgs ?? "").Replace("\"", "").Trim();
            var sb = new StringBuilder();
            sb.AppendLine("@echo off");
            sb.AppendLine("setlocal enableextensions");
            sb.AppendLine("set N=0");
            sb.AppendLine("set PID=" + Process.GetCurrentProcess().Id);
            sb.AppendLine("set EXE=" + exe);
            sb.AppendLine("set BAK=%EXE%.old");
            WaitLoop(sb);
            sb.AppendLine(":swap");
            sb.AppendLine("if exist \"%BAK%\" del /q \"%BAK%\" >nul");
            sb.AppendLine("move /y \"%EXE%\" \"%BAK%\" >nul");
            if (_last?.kind == "zip")
            {
                string staged = Path.Combine(UpdateDir, "staged");
                sb.AppendLine("robocopy \"" + staged + "\" \"" + dir + "\" /E /NFL /NDL /NJH /NJS /NP >nul");
                sb.AppendLine("if %ERRORLEVEL% GEQ 8 ( move /y \"%BAK%\" \"%EXE%\" >nul & goto end )");
                // single-file exe из zip уже легло robocopy; .old остаётся как откат.
            }
            else
            {
                sb.AppendLine("move /y \"" + _stagedExe + "\" \"%EXE%\" >nul");
                sb.AppendLine("if errorlevel 1 ( move /y \"%BAK%\" \"%EXE%\" >nul & goto end )");
            }
            sb.AppendLine("start \"\" \"%EXE%\" " + args);
            sb.AppendLine(":end");
            sb.AppendLine("del \"%~f0\" >nul");
            sb.AppendLine("endlocal");
            File.WriteAllText(script, sb.ToString(), new UTF8Encoding(false));

            Launch(script);
            Log.Write("обновления: подменщик запущен, exe " + exe + " → " + _last.tag);
            _state = "applied";
            await Task.CompletedTask;
            return Snapshot(ApiFor(""));
        }

        /// <summary>
        /// Откат: возвращаем Ruin-DE.exe.old на место. Файлы, которые portable-архив добавил
        /// рядом (свои dll, UPDATE.txt), остаются — это честно написано в подсказке кнопки.
        /// </summary>
        public static async Task<object> RollbackAsync(string extraArgs)
        {
            string exe = ExePath, dir = AppDir;
            string bak = exe + ".old";
            if (!File.Exists(bak)) return Fail("рядом с программой нет Ruin-DE.exe.old — возвращать нечего");
            if (!CanWrite(dir)) return Fail("папка " + dir + " закрыта на запись — верните файл руками: " + bak);

            string args = (extraArgs ?? "").Replace("\"", "").Trim();
            var sb = new StringBuilder();
            sb.AppendLine("@echo off");
            sb.AppendLine("setlocal enableextensions");
            sb.AppendLine("set N=0");
            sb.AppendLine("set PID=" + Process.GetCurrentProcess().Id);
            sb.AppendLine("set EXE=" + exe);
            sb.AppendLine("set BAK=%EXE%.old");
            WaitLoop(sb);
            sb.AppendLine(":swap");
            sb.AppendLine("if not exist \"%BAK%\" goto end");
            sb.AppendLine("del /q \"%EXE%.new\" >nul 2>&1");
            sb.AppendLine("move /y \"%BAK%\" \"%EXE%\" >nul");
            sb.AppendLine("if errorlevel 1 goto end");
            sb.AppendLine("start \"\" \"%EXE%\" " + args);
            sb.AppendLine(":end");
            sb.AppendLine("del \"%~f0\" >nul");
            sb.AppendLine("endlocal");
            string script = Path.Combine(UpdateDir, "rollback.cmd");
            Directory.CreateDirectory(UpdateDir);
            File.WriteAllText(script, sb.ToString(), new UTF8Encoding(false));
            Launch(script);

            Log.Write("обновления: подменщик отката запущен, " + bak + " → " + exe);
            _state = "applied";
            _note = "возвращаю " + (string.IsNullOrEmpty(ProductVersion(bak)) ? "предыдущую" : ProductVersion(bak)) +
                " — файлы из архива рядом останутся";
            await Task.CompletedTask;
            return Snapshot(ApiFor(""));
        }

        /// <summary>Цикл ожидания выхода процесса: ping вместо timeout, у скрипта нет консоли.</summary>
        private static void WaitLoop(StringBuilder sb)
        {
            sb.AppendLine(":wait");
            sb.AppendLine("ping -n 2 127.0.0.1 >nul");
            sb.AppendLine("tasklist /FI \"PID eq %PID%\" 2>nul | findstr /I /C:\"%PID%\" >nul");
            sb.AppendLine("if not errorlevel 1 ( set /a N+=1 & if %N% LSS 25 goto wait )");
        }

        private static void Launch(string script)
        {
            var psi = new ProcessStartInfo
            {
                FileName = "cmd.exe",
                Arguments = "/c \"\"" + script + "\"\"",
                UseShellExecute = false,
                CreateNoWindow = true,
                WorkingDirectory = UpdateDir,
            };
            Process.Start(psi);
        }

        private static void WritePending()
        {
            try
            {
                Directory.CreateDirectory(UpdateDir);
                File.WriteAllText(PendingFile, JsonSerializer.Serialize(new
                {
                    from = Host.Version, to = _last?.tag ?? "", at = DateTime.UtcNow.ToString("o"),
                    asset = _last?.asset ?? "",
                }), new UTF8Encoding(false));
            }
            catch (Exception ex) { Log.Write("обновления: метку подмены не записать — " + ex.Message); }
        }

        /// <summary>
        /// «Я только что обновился?» — ответ на старте. Метка читается один раз и удаляется,
        /// чтобы не показывать приветствие при каждом последующем запуске.
        /// </summary>
        public static object Pending(bool consume = true)
        {
            try
            {
                if (!File.Exists(PendingFile)) return new { found = false, current = Host.Version };
                string json = File.ReadAllText(PendingFile);
                if (consume) { try { File.Delete(PendingFile); } catch { } }
                using var doc = JsonDocument.Parse(json);
                string from = Str(doc.RootElement, "from"), to = Str(doc.RootElement, "to");
                bool swapped = Compare(from, Host.Version) != 0 || Compare(to, Host.Version) == 0;
                Log.Write("обновления: метка подмены " + from + " → " + to + ", стоит " + Host.Version);
                return new
                {
                    found = true, from, to, at = Str(doc.RootElement, "at"),
                    asset = Str(doc.RootElement, "asset"), current = Host.Version,
                    swapped, updateDir = UpdateDir, rollback = RollbackInfo(),
                };
            }
            catch (Exception ex)
            {
                Log.Write("обновления: метка не прочитана — " + ex.Message);
                return new { found = false, current = Host.Version, error = ex.Message };
            }
        }

        private static object Fail(string err)
        {
            _state = "error"; _error = err;
            Log.Write("обновления: " + err);
            return Snapshot("");
        }

        private static bool CanWrite(string dir)
        {
            try
            {
                string probe = Path.Combine(dir, ".ruin-write-probe");
                File.WriteAllText(probe, "1");
                File.Delete(probe);
                return true;
            }
            catch { return false; }
        }

        /* ------------------------------------------------------------------ снимок */

        public static object Snapshot(string api)
        {
            int cmp = _last == null ? 0 : Compare(Host.Version, _last.tag);
            bool hasBeta = _releases.Any(r => r.prerelease && Compare(Host.Version, r.tag) > 0);
            return new
            {
                // ok = «запрос прошёл без ошибки»: страница по одному полю решает, показывать ли ошибку.
                ok = _state != "error",
                state = _state,
                error = _error,
                note = _note,
                current = Host.Version,
                repo = string.IsNullOrEmpty(_repo) ? RepoFor("") : _repo,
                api,
                beta = _beta,
                hasBeta,
                tag = _last?.tag ?? "",
                name = _last?.name ?? "",
                notes = _last?.notes ?? "",
                page = _last?.page ?? "",
                published = _last?.published ?? "",
                asset = _last?.asset ?? "",
                kind = _last?.kind ?? "",
                size = _last?.size ?? 0,
                sha = _last?.sha ?? "",
                sidecar = _last?.sidecar ?? "",
                prerelease = _last?.prerelease ?? false,
                choice = _choice,
                releases = _releases.Take(ShowList).Select(r => new
                {
                    tag = r.tag, name = r.name, published = r.published, asset = r.asset,
                    kind = r.kind, size = r.size, page = r.page, prerelease = r.prerelease,
                    newer = Compare(Host.Version, r.tag) > 0,
                    mine = string.Equals(r.tag, Host.Version, StringComparison.OrdinalIgnoreCase),
                }).ToList(),
                checkedAt = _checkedAt == DateTime.MinValue ? "" : _checkedAt.ToString("o"),
                fromCache = _fromCache,
                etag = _etag,
                hasUpdate = _last != null && cmp > 0,
                pct = _pct,
                got = _got,
                total = _total,
                speed = _state == "downloading"
                    ? (long)(_got / Math.Max(0.001, (DateTime.UtcNow - _tick).TotalSeconds)) : 0,
                staged = _staged,
                stagedExe = _stagedExe,
                stagedVersion = _stagedVersion,
                shaOk = _shaOk,
                shaChecked = _shaChecked,
                shaMode = _shaMode,
                localSha = _localSha,
                resumed = _resumed,
                attempts = _attempts,
                exe = ExePath,
                appDir = AppDir,
                updateDir = UpdateDir,
                rollback = RollbackInfo(),
            };
        }

        /// <summary>Есть ли что возвращать: файл .old рядом с запущенным exe.</summary>
        private static object RollbackInfo()
        {
            string bak = ExePath + ".old";
            bool exists = false;
            long size = 0;
            try { exists = File.Exists(bak); if (exists) size = new FileInfo(bak).Length; } catch { }
            return new { available = exists, path = bak, size, version = exists ? ProductVersion(bak) : "" };
        }

        public static object Status(string repo) => Snapshot(repo == null ? "" : ApiFor(repo));

        /* ------------------------------------------------------------------ мелочь */

        private static string Str(JsonElement e, string name)
        {
            try
            {
                if (!e.TryGetProperty(name, out var v)) return "";
                return v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
            }
            catch { return ""; }
        }

        private static long Num64(JsonElement e)
        {
            try { return e.GetProperty("size").GetInt64(); } catch { return 0; }
        }

        private static bool Bool(JsonElement e, string name)
        {
            try { return e.GetProperty(name).GetBoolean(); } catch { return false; }
        }

        /// <summary>"sha256:AB.." → "ab.."; пустая строка остаётся пустой — это важный случай.</summary>
        private static string Clean(string sha)
        {
            sha = (sha ?? "").Trim();
            int colon = sha.IndexOf(':');
            if (colon > 0) sha = sha.Substring(colon + 1);
            int space = sha.IndexOf(' ');
            if (space > 0) sha = sha.Substring(0, space);
            return sha.ToLowerInvariant();
        }

        private static string Safe(string name)
        {
            foreach (var bad in Path.GetInvalidFileNameChars()) name = name.Replace(bad, '_');
            return name.Length > 120 ? name.Substring(name.Length - 120) : name;
        }

        /// <summary>Тело релиза может быть длинным — в ответ странице хватает начала.</summary>
        private static string Cut(string s, int max)
        {
            s = s ?? "";
            return s.Length <= max ? s : s.Substring(0, max) + "…";
        }

        /// <summary>
        /// Текст ошибки всегда с адресом: без него «нет связи с GitHub — проверьте VPN»
        /// выглядит правдоподобно даже тогда, когда перебивка RUIN_UPDATE_API/--api
        /// указывает на незапущенный локальный стенд-дубль. Плюс внутренняя причина —
        /// там живёт «Подключение не установлено» против «не удалось разрешить имя».
        /// </summary>
        private static string Friendly(Exception ex, string api)
        {
            string where = HostOf(string.IsNullOrEmpty(api) ? ApiFor("") : api);
            bool github = where.IndexOf("github", StringComparison.OrdinalIgnoreCase) >= 0;
            if (ex is HttpRequestException)
            {
                string why = ex.InnerException != null ? ex.InnerException.Message : ex.Message;
                return "нет связи с " + where + " — " + why + (github ? " · проверьте интернет или VPN" : " · сервер не отвечает");
            }
            if (ex is TaskCanceledException) return where + " не ответил за 2 минуты";
            return ex.Message;
        }

        /// <summary>Хост с портом из адреса API — «api.github.com», «127.0.0.1:8791».</summary>
        private static string HostOf(string api)
        {
            try
            {
                var u = new Uri(api);
                return u.IsDefaultPort ? u.Host : u.Host + ":" + u.Port;
            }
            catch { return api; }
        }
    }
}
