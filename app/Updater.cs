/*
 * Канал обновлений Ruin DE.
 *
 * Идея: приложение ничего не отправляет наружу — оно только спрашивает у GitHub,
 * есть ли релиз свежее, и по желанию пользователя качает сам файл программы.
 * Никакой статистики, никаких идентификаторов: запрос к api.github.com выглядит
 * как запрос любого читателя релизов.
 *
 * Три шага, каждый отдельно и каждый отменяемый:
 *   check     — манифест latest + сравнение версий (своё решение, что свежее);
 *   download  — asset в %LOCALAPPDATA%\RuinDE\update, потоково, с SHA-256 по digest GitHub;
 *   apply     — cmd-скрипт ждёт выхода процесса, сохраняет .old и подменяет файл,
 *               затем запускает новый exe с теми же аргументами.
 *
 * exe нельзя перезаписать самим собой на ходу — отсюда скрипт-подменщик.
 * Релиз может лежать и в zip (portable-сборка): тогда подменяется папка целиком.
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
        public long size;
    }

    internal static class Updater
    {
        /// <summary>Своё репозиторий с релизами; подменяется настройкой страницы или окружением.</summary>
        public const string DefaultRepo = "Featheroff/Ruin-DE";

        /// <summary>Потолок asset: 2,4 МБ на обычную сборку, 70 МБ на portable — с запасом.</summary>
        private const long MaxBytes = 400L * 1024 * 1024;

        private static readonly HttpClient Http = Create();

        // Состояние одного сеанса: страница переспрашивает его после перезагрузки вкладки.
        private static Release _last;
        private static string _repo = "";
        private static string _state = "idle";
        private static string _error = "";
        private static long _got, _total;
        private static int _pct;
        private static string _staged = "";
        private static string _stagedExe = "";
        private static bool _shaOk;
        private static CancellationTokenSource _cts;
        private static DateTime _tick = DateTime.UtcNow;

        /// <summary>Аргументы для перезапуска после подмены: только переданный jar, без флагов обновления.</summary>
        public static string ApplyArgs = "";

        public static string State => _state;
        public static string Page => _last?.page ?? "";
        public static Release Last => _last;
        public static string Error => _error;
        public static string Staged => _staged;
        public static string StagedExe => _stagedExe;
        public static bool ShaOk => _shaOk;
        public static long Got => _got;

        private static HttpClient Create()
        {
            var h = new HttpClient();
            h.Timeout = TimeSpan.FromSeconds(120);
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
        /// «0.1.1 rev4», «1.2.0 rev Alpha» и «v0.2.0» приводятся к (ядро, ревизия).
        /// Ревизия считается только когда ядра совпадают: тег 0.2.0 свежее 0.1.1 независимо от rev.
        /// С rev10 на rev Alpha ревизия перестала быть числом, поэтому стадия получает
        /// отрицательный номер: alpha &lt; beta &lt; rc &lt; любая числовая ревизия. Так честный
        /// тег v1.2.0 (без стадии) предлагается как обновление альфе того же ядра, а «rev Beta»
        /// свежее «rev Alpha» — прежнее сравнение молча дало бы ноль в обоих случаях.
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

        /// <summary>Порядок именных стадий; незнакомое слово считаем самой ранней сборкой.</summary>
        private static int StageNum(string name)
        {
            switch ((name ?? "").ToLowerInvariant())
            {
                case "alpha": return -3;
                case "beta": return -2;
                case "rc": return -1;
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

        public static async Task<object> CheckAsync(string repo)
        {
            string api = ApiFor(repo);
            _repo = RepoFor(repo);
            _state = "checking";
            _error = "";
            try
            {
                using var resp = await Http.GetAsync(api + "/releases/latest");
                string body = await resp.Content.ReadAsStringAsync();
                if (!resp.IsSuccessStatusCode)
                {
                    _state = "error";
                    _error = "GitHub ответил " + (int)resp.StatusCode + " " + resp.StatusCode;
                    if (resp.StatusCode == System.Net.HttpStatusCode.NotFound)
                        _error += " — в " + RepoFor(repo) + " пока нет опубликованных релизов";
                    Log.Write("обновления: " + _error + " (" + api + ")");
                    return Snapshot(api);
                }
                _last = ParseRelease(JsonDocument.Parse(body).RootElement);
                int cmp = Compare(Host.Version, _last.tag);
                _state = cmp > 0 ? "available" : "latest";
                Log.Write($"обновления: тег {_last.tag} против {_stateOf(cmp)} текущей {Host.Version} · asset {_last.asset}");
            }
            catch (Exception ex)
            {
                _state = "error";
                _error = Friendly(ex, api);
                Log.Write("обновления: проверка упала — " + ex.Message);
            }
            return Snapshot(api);
        }

        private static string _stateOf(int cmp) => cmp > 0 ? "новее" : cmp < 0 ? "старше" : "равна";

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
                }
            }
            return rel;
        }

        /* ------------------------------------------------------------------ загрузка */

        public static async Task<object> DownloadAsync(Func<object, Task> send, string repo)
        {
            if (_last == null || string.IsNullOrWhiteSpace(_last.url))
            {
                _state = "error";
                _error = "сначала проверьте обновления";
                return Snapshot(ApiFor(repo));
            }
            if (_state == "downloading") return Snapshot(ApiFor(repo));

            Directory.CreateDirectory(UpdateDir);
            string target = Path.Combine(UpdateDir, Safe(_last.asset.Length > 0 ? _last.asset : "Ruin-DE.exe"));
            _staged = ""; _stagedExe = ""; _shaOk = false;
            _got = 0; _total = _last.size; _pct = 0;
            _state = "downloading"; _error = ""; _tick = DateTime.UtcNow;
            _cts = new CancellationTokenSource(TimeSpan.FromMinutes(15));

            try
            {
                using var req = new HttpRequestMessage(HttpMethod.Get, _last.url);
                using var resp = await Http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, _cts.Token);
                if (!resp.IsSuccessStatusCode)
                {
                    _state = "error"; _error = "скачивание: GitHub ответил " + (int)resp.StatusCode;
                    return Snapshot(ApiFor(repo));
                }
                long? len = resp.Content.Headers.ContentLength;
                if (len.HasValue && len.Value > 0) _total = len.Value;

                string tmp = target + ".part";
                if (File.Exists(tmp)) File.Delete(tmp);
                string hex;
                long done = 0;
                using (var net = await resp.Content.ReadAsStreamAsync(_cts.Token))
                using (var fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 17))
                using (var sha = SHA256.Create())
                {
                    var buf = new byte[1 << 16];
                    int read;
                    DateTime next = DateTime.MinValue;
                    while ((read = await net.ReadAsync(buf, 0, buf.Length, _cts.Token)) > 0)
                    {
                        sha.TransformBlock(buf, 0, read, null, 0);
                        await fs.WriteAsync(buf, 0, read, _cts.Token);
                        done += read;
                        if (done > MaxBytes) throw new IOException("файл больше 400 МБ — скачивание остановлено");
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
                                });
                            }
                        }
                    }
                    sha.TransformFinalBlock(Array.Empty<byte>(), 0, 0);
                    _got = done;
                    hex = Convert.ToHexString(sha.Hash!).ToLowerInvariant();
                }

                // Потоки закрыты — только теперь файл можно двигать или удалять:
                // пока FileStream открыт, Windows не отдаёт его ни move, ни delete.
                string want = _last.sha.StartsWith("sha256:", StringComparison.OrdinalIgnoreCase)
                    ? _last.sha.Substring(7).Trim() : "";
                _shaOk = string.IsNullOrEmpty(want) || hex == want.ToLowerInvariant();
                if (!_shaOk)
                {
                    _state = "error";
                    _error = "SHA-256 не совпала: ждали " + want + ", получили " + hex;
                    try { File.Delete(tmp); } catch (Exception del) { _error += " (кусок не удалён: " + del.Message + ")"; }
                    Log.Write("обновления: " + _error);
                    return Snapshot(ApiFor(repo));
                }
                if (File.Exists(target)) File.Delete(target);
                File.Move(tmp, target);
                _staged = target;
                Log.Write($"обновления: скачан {Path.GetFileName(target)} ({done} Б) · sha256 {hex}");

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
                        return Snapshot(ApiFor(repo));
                    }
                    _stagedExe = exe;
                }
                else _stagedExe = target;

                _pct = 100;
                _state = "ready";
            }
            catch (OperationCanceledException)
            {
                _state = "error"; _error = "скачивание отменено";
            }
            catch (Exception ex)
            {
                _state = "error"; _error = Friendly(ex, ApiFor(repo));
                Log.Write("обновления: загрузка упала — " + ex.Message);
            }
            return Snapshot(ApiFor(repo));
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

            string script = Path.Combine(UpdateDir, "apply.cmd");
            string args = (extraArgs ?? "").Replace("\"", "").Trim();
            var sb = new StringBuilder();
            sb.AppendLine("@echo off");
            sb.AppendLine("setlocal enableextensions");
            sb.AppendLine("set N=0");
            sb.AppendLine("set PID=" + Process.GetCurrentProcess().Id);
            sb.AppendLine("set EXE=" + exe);
            sb.AppendLine("set BAK=%EXE%.old");
            sb.AppendLine(":wait");
            // ping вместо timeout: у скрипта нет консоли, а timeout требует stdin.
            sb.AppendLine("ping -n 2 127.0.0.1 >nul");
            sb.AppendLine("tasklist /FI \"PID eq %PID%\" 2>nul | findstr /I /C:\"%PID%\" >nul");
            sb.AppendLine("if not errorlevel 1 ( set /a N+=1 & if %N% LSS 25 goto wait )");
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

            var psi = new ProcessStartInfo
            {
                FileName = "cmd.exe",
                Arguments = "/c \"\"" + script + "\"\"",
                UseShellExecute = false,
                CreateNoWindow = true,
                WorkingDirectory = UpdateDir,
            };
            try { Process.Start(psi); }
            catch (Exception ex) { return Fail("не удалось запустить подменщик: " + ex.Message); }

            Log.Write("обновления: подменщик запущен, exe " + exe + " → " + _last.tag);
            _state = "applied";
            await Task.CompletedTask;
            return Snapshot(ApiFor(""));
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
            return new
            {
                // ok = «запрос прошёл без ошибки»: страница по одному полю решает, показывать ли ошибку.
                ok = _state != "error",
                state = _state,
                error = _error,
                current = Host.Version,
                repo = string.IsNullOrEmpty(_repo) ? RepoFor("") : _repo,
                api,
                tag = _last?.tag ?? "",
                name = _last?.name ?? "",
                notes = _last?.notes ?? "",
                page = _last?.page ?? "",
                published = _last?.published ?? "",
                asset = _last?.asset ?? "",
                kind = _last?.kind ?? "",
                size = _last?.size ?? 0,
                sha = _last?.sha ?? "",
                hasUpdate = _last != null && cmp > 0,
                pct = _pct,
                got = _got,
                total = _total,
                staged = _staged,
                stagedExe = _stagedExe,
                shaOk = _shaOk,
                exe = ExePath,
                appDir = AppDir,
            };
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
