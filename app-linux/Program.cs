/*
 * Ruin DE [ Beta ] — оболочка для Linux.
 *
 * Это отдельная сборка поверх той же страницы: движок (src/*.js) и Ruin-DE.html не меняются,
 * app/Program.cs (WinForms + WebView2) в этот проект не входит и остаётся как есть. Окно даёт
 * Photino — GTK3 + WebKitGTK 4.1, тот же подход, что у «открытой» части Chrome.
 *
 * Главное ограничение Photino, из которого вытекает вся конструкция: аналога
 * CoreWebView2.ExecuteScriptAsync нет. Хост не может вызвать функцию страницы — он умеет
 * только прислать ей сообщение, а что с ним делать, страница решает сама. Отсюда три отличия
 * от Windows-оболочки:
 *   1. мост вшивается в HTML при распаковке страницы (linuxboot.js + RUIN_ENV + RUIN_STATE),
 *      потому что AddScriptToExecuteOnDocumentCreatedAsync тут нечем заменить;
 *   2. загрузка jar — сообщение {t:'loadBytes'}: страница забирает байты сама, когда RuinApp
 *      готов (очередь в бутстрапе), а не по вызову из C#;
 *   3. самопроверка считается на стороне страницы: оболочка шлёт {t:'selftest', …}, ждёт
 *      {t:'selftest', report} и пишет отчёт в --out.
 *
 * Буфер обмена отдельной дороги не требует: WebKit пишет в нём сам, окну включён
 * JavascriptClipboardAccessEnabled. Поэтому в Linux-мосту нет clip — иначе страница рапортовала
 * бы «скопировано» там, где ничего не легло (на Windows доказательством служит нативная запись).
 *
 * Нити: окно крутится на той, что вызвала WaitForClose, обработчики сообщений приходят с неё.
 * Диалоги Photino внутри делают Invoke на нить окна, поэтому их ждём асинхронно и никогда
 * блокируем нить окна — иначе GTK-цикл встанет и ответ из диалога не придёт никогда.
 */

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using Photino.NET;

namespace RuinDE
{
    /* ================================================================== запуск */

    internal static class Program
    {
        private static int Main(string[] args)
        {
            var opt = Options.Parse(args);

            // Порядок важен: Log пишет в UserState.Dir, поэтому путь задаём до первой строки лога.
            UserState.Dir = string.IsNullOrWhiteSpace(opt.DataDir) ? DefaultDataDir() : opt.DataDir;
            try { Directory.CreateDirectory(UserState.Dir); } catch { }

            if (opt.ShowVersion) { Console.WriteLine(Host.Title + " · linux-x64"); return 0; }
            if (opt.ShowHelp) { Console.WriteLine(Options.HelpText()); return 0; }

            // WebKitGTK 2.4x на NVIDIA и в Wayland рисует чёрное окно — штатная заплатка отключение
            // dmabuf-рендерера. Пользовательская переменная сильнее нашей: трогаем только пустое место.
            if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable("WEBKIT_DISABLE_DMABUF_RENDERER")))
                Environment.SetEnvironmentVariable("WEBKIT_DISABLE_DMABUF_RENDERER", "1");

            Log.Write("старт: " + Host.Title + " · " + RuntimeInformation.OSDescription +
                      " · " + (RuntimeInformation.ProcessArchitecture == Architecture.X64 ? "x64" : RuntimeInformation.ProcessArchitecture.ToString()));
            if (opt.Update) return UpdateCli.Run(opt);
            return new Shell(opt).Run();
        }

        /// <summary>~/.local/share/RuinDE — туда же, куда Windows-версия пишет %LOCALAPPDATA%\\RuinDE.</summary>
        public static string DefaultDataDir()
        {
            string local = "";
            try { local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData) ?? ""; } catch { }
            if (string.IsNullOrWhiteSpace(local))
                local = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".local", "share");
            return Path.Combine(local, "RuinDE");
        }
    }

    internal sealed class Options
    {
        public bool SelfTest;
        public string Out = "";
        public string DataDir;
        public string JarPath;
        public int Seconds = 60;
        public string Shots;
        public bool Update;
        public bool UpdateCheckOnly;
        public bool UpdateApply;
        public string Expect = "";
        public string UpdateRepo = "";
        public string UpdateApi = "";
        public bool ShowHelp;
        public bool ShowVersion;

        /// <summary>Флаги совпадают с Windows-exe, чтобы не плодить два языка команд.</summary>
        public static Options Parse(string[] args)
        {
            var o = new Options();
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                string L = a.ToLowerInvariant();
                if (L == "--selftest") { o.SelfTest = true; continue; }
                if (L == "--version") { o.ShowVersion = true; continue; }
                if (L == "--help" || L == "-h") { o.ShowHelp = true; continue; }
                if (L == "--out" && i + 1 < args.Length) { o.Out = Path.GetFullPath(args[++i]); continue; }
                if (L == "--data" && i + 1 < args.Length) { o.DataDir = Path.GetFullPath(args[++i]); continue; }
                if (L == "--seconds" && i + 1 < args.Length) { int.TryParse(args[++i], out o.Seconds); continue; }
                if (L == "--shots" && i + 1 < args.Length) { o.Shots = Path.GetFullPath(args[++i]); o.SelfTest = true; continue; }
                if (L == "--update") { o.Update = true; continue; }
                if (L == "--update-check") { o.Update = true; o.UpdateCheckOnly = true; continue; }
                if (L == "--update-apply") { o.Update = true; o.UpdateApply = true; continue; }
                if (L == "--expect" && i + 1 < args.Length) { o.Expect = args[++i]; continue; }
                if (L == "--repo" && i + 1 < args.Length) { o.UpdateRepo = args[++i]; o.Update = true; continue; }
                if (L == "--api" && i + 1 < args.Length) { o.UpdateApi = args[++i]; o.Update = true; continue; }
                // Приняты и честно проигнорированы: окна без экрана и cmd-подменщик — это Windows.
                if (L == "--hidden" || L == "--projbuild" || L == "--restart") continue;
                if (a.StartsWith("-")) { Log.Write("флаг пропущен: " + a); continue; }
                if (File.Exists(a)) o.JarPath = Path.GetFullPath(a);
            }
            if (o.SelfTest && string.IsNullOrEmpty(o.Out))
                o.Out = Path.Combine(Path.GetTempPath(), "ruin-de-selftest-linux.json");
            return o;
        }

        public static string HelpText()
        {
            return
                "Ruin DE [ Beta ] — декомпилятор Java, сборка для Linux (Photino + WebKitGTK)\n" +
                "\n" +
                "  ./Ruin-DE                    открыть приложение\n" +
                "  ./Ruin-DE path/to.jar        открыть и сразу разобрать jar\n" +
                "  ./Ruin-DE --selftest [jar]   самопроверка без диалогов: отчёт JSON в --out, таймаут --seconds\n" +
                "  ./Ruin-DE --data PATH        папка настроек вместо ~/.local/share/RuinDE\n" +
                "  ./Ruin-DE --update-check     канал обновлений: что отвечает GitHub, без окна\n" +
                "  ./Ruin-DE --version          версия сборки\n" +
                "\n" +
                "Нужны библиотеки: sudo apt install -y libwebkit2gtk-4.1-0 libnotify4\n" +
                "           (Fedora: webkit2gtk4.1 libnotify · Arch: webkit2gtk-4.1 libnotify)\n" +
                "Без них Photino не поднимет окно — это не баг сборки, а недостающая система.\n" +
                "Снимки экрана (--shots) и авто-подмена файла (--update-apply) на Linux не работают:\n" +
                "аналога PrintWindow и cmd-подменщика нет; вместо этого --selftest пишет отчёт.\n";
        }
    }

    /* ===================================================================== окно */

    internal sealed class Shell
    {
        private readonly Options _opt;
        private PhotinoWindow _win;
        private string _webDir = "", _htmlPath = "";
        private bool _created;
        private int _exit;
        private int _saving;
        private int _sendFails;
        private readonly List<string> _queue = new();
        private readonly object _gate = new();
        private readonly TaskCompletionSource<bool> _ready =
            new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        private TaskCompletionSource<JsonObject> _report;

        /// <summary>Если задан — экспорт пишется туда без диалога (нужно для --selftest).</summary>
        public string AutoSaveDir;

        public Shell(Options opt) { _opt = opt; }

        /* ------------------------------------------------------------------ запуск */

        public int Run()
        {
            if (_opt.SelfTest) PrepareSelfTest();
            LayoutHtml();
            if (!string.IsNullOrEmpty(_opt.Shots))
                Log.Write("снимки экрана Linux-оболочка не делает (нет аналога PrintWindow) · отчёт — в " + _opt.Out);

            try
            {
                OpenWindow();
                if (_opt.SelfTest) _ = Task.Run(SelfTestAsync);
                else if (!string.IsNullOrEmpty(_opt.JarPath)) _ = Task.Run(() => LoadJar(_opt.JarPath));
                // Native-окно Photino создаёт лениво — вот здесь, а не в конструкторе PhotinoWindow,
                // поэтому и DllNotFoundException прилетает из WaitForClose.
                _win.WaitForClose();
            }
            catch (Exception ex)
            {
                // Не хватает webkit2gtk или libnotify — человек получает «Aborted (core dumped)»
                // и ни о чём не догадывается, поэтому имя недостающей библиотеки показываем целиком.
                var root = ex;
                while (root.InnerException != null) root = root.InnerException;
                Log.Write("окно не открылось: " + root.GetType().Name + " · " + root.Message);
                Console.Error.WriteLine("Окно не открылось: " + root.GetType().Name);
                Console.Error.WriteLine("  " + root.Message.Replace("\n", "\n  "));
                Console.Error.WriteLine("Нужны библиотеки: sudo apt install -y libwebkit2gtk-4.1-0 libnotify4");
                Console.Error.WriteLine("             (Fedora: webkit2gtk4.1 libnotify · Arch: webkit2gtk-4.1 libnotify)");
                Console.Error.WriteLine("Подробности — в " + Path.Combine(UserState.Dir, "log.txt"));
                return 3;
            }

            Log.Write("окно закрыто · код " + _exit);
            return _exit;
        }

        /// <summary>
        /// Всё, что касается нативного окна Photino. Вынесено из Run(), потому что DllNotFoundException
        /// прилетает именно отсюда и обработчик должен быть один — с внятным текстом про зависимости.
        /// </summary>
        private void OpenWindow()
        {
            _win = new PhotinoWindow();
            _win.LogVerbosity = 0;                       // свои строки в логе, «Photino.NET: ...» в консоли не нужен
            var mem = WindowMemory.Restore();
            _win.SetTitle(Host.Title);
            try
            {
                _win.SetUseOsDefaultSize(false);
                _win.SetUseOsDefaultLocation(false);
                _win.SetSize(mem.width, mem.height);
                _win.SetLocation(new Point(mem.left, mem.top));
                _win.SetMaximized(mem.max);
            }
            catch (Exception ex) { Log.Write("размер окна: " + ex.Message); }
            try { _win.SetMinSize(900, 560); } catch { }

            string icon = Icon.Unpack();
            if (!string.IsNullOrEmpty(icon)) { try { _win.SetIconFile(icon); } catch { } }

            // Как в Windows-версии: отладочные инструменты закрыты, контекстное меню браузера не нужен.
            try { _win.SetDevToolsEnabled(false); } catch { }
            try { _win.SetContextMenuEnabled(false); } catch { }
            // «Скопировать» на вкладке «Градиент» пишется через navigator.clipboard. Без флага
            // WebKit даст отказ, и страница честно сообщит «не скопировано» — но лучше разрешить.
            try { _win.SetJavascriptClipboardAccessEnabled(true); } catch { }

            _win.RegisterWebMessageReceivedHandler(OnMessage);
            _win.RegisterWindowCreatedHandler((s, e) => Flush());
            _win.RegisterSizeChangedHandler((s, sz) => WindowMemory.Remember(_win));
            _win.RegisterLocationChangedHandler((s, p) => WindowMemory.Remember(_win));
            _win.RegisterWindowClosingHandler((s, e) => { WindowMemory.Remember(_win); return false; });

            _win.Load(_htmlPath);
            Log.Write("окно: " + _htmlPath);
        }

        /// <summary>
        /// Самопроверка живёт в своей папке данных: боевые settings.json и log.txt не должны
        /// меняться от прогона. Права на каталоги раздаём напрямую — диалогов не будет.
        /// </summary>
        private void PrepareSelfTest()
        {
            if (string.IsNullOrEmpty(_opt.DataDir)) _opt.DataDir = Path.Combine(Path.GetTempPath(), "RuinDE-linux-selftest-data");
            UserState.Dir = _opt.DataDir;
            AutoSaveDir = Path.Combine(Path.GetTempPath(), "RuinDE-linux-selftest-out");
            TryDelete(AutoSaveDir);
            TryDelete(_opt.DataDir);
            try
            {
                Directory.CreateDirectory(_opt.DataDir);
                // Путь обновления, а не чистой установки: как после rev3 (тема night, флага миграции нет).
                File.WriteAllText(Path.Combine(_opt.DataDir, "settings.json"),
                    "{\"theme\":\"night\",\"accent\":\"blue\",\"uifs\":14,\"fs\":13,\"density\":\"normal\",\"wrap\":true,\"cursor\":\"sys\",\"gutter\":true}");
            }
            catch { }
            Workspace.Grant(_opt.DataDir);
            Workspace.Grant(Path.GetTempPath());
            Log.Write("самопроверка: данные " + _opt.DataDir + " · экспорт " + AutoSaveDir);
        }

        private static void TryDelete(string dir)
        {
            try { if (Directory.Exists(dir)) Directory.Delete(dir, true); } catch { }
        }

        /* ------------------------------------------------- распаковка страницы + мост */

        private void LayoutHtml()
        {
            _webDir = Path.Combine(UserState.Dir, "web");
            try { Directory.CreateDirectory(_webDir); } catch { }

            string doc = InjectAfterHead(Embedded.Html, BootScript());
            _htmlPath = Path.Combine(_webDir, "index.html");
            string stamp = Sha(doc);

            string old = null;
            try { if (File.Exists(_htmlPath)) old = File.ReadAllText(_htmlPath); } catch { old = null; }
            if (old == null || Sha(old) != stamp)
                File.WriteAllText(_htmlPath, doc, new UTF8Encoding(false));
            File.WriteAllText(Path.Combine(_webDir, ".build"), stamp, new UTF8Encoding(false));
            Log.Write("страница: " + doc.Length + " символов · " + stamp.Substring(0, 12));
        }

        /// <summary>Скрипт, который страница видит до своих: настройки окружения + мост.</summary>
        private string BootScript()
        {
            var info = new
            {
                host = "Ruin DE для Linux",
                app = Host.Version,
                devtools = false,
                data = UserState.Dir,
                platform = "linux",
            };
            var sb = new StringBuilder("<script>window.RUIN_ENV=");
            sb.Append(JsonSerializer.Serialize(info)).Append(';');
            string state = UserState.Load();
            if (!string.IsNullOrWhiteSpace(state)) sb.Append("window.RUIN_STATE=").Append(JsonSerializer.Serialize(state)).Append(';');
            sb.Append('\n').Append(Embedded.Boot).Append("</script>");
            return sb.ToString();
        }

        /// <summary>Вставка строго после открывающего &lt;head&gt;: window.RUIN обязан существовать раньше первого скрипта страницы.</summary>
        private static string InjectAfterHead(string html, string script)
        {
            int i = html.IndexOf("<head", StringComparison.OrdinalIgnoreCase);
            if (i < 0) return script + html;
            int j = html.IndexOf('>', i);
            if (j < 0) return script + html;
            return html.Substring(0, j + 1) + "\n" + script + html.Substring(j + 1);
        }

        private static string Sha(string s)
        {
            using var sha = System.Security.Cryptography.SHA256.Create();
            return Convert.ToHexString(sha.ComputeHash(Encoding.UTF8.GetBytes(s))).ToLowerInvariant();
        }

        /* -------------------------------------------------------------- исходящие */

        /// <summary>
        /// Photino бросает исключение, пока окно не создано, поэтому всё, что shell хочет странице
        /// до WindowCreated, лежит в очереди и уходит одним залпом при создании.
        /// </summary>
        public void Send(object payload)
        {
            string json;
            try { json = payload is string s ? s : JsonSerializer.Serialize(payload); }
            catch (Exception ex) { LogFirst("send: сериализация " + ex.Message); return; }
            lock (_gate)
            {
                if (!_created) { _queue.Add(json); return; }
            }
            try { _win.SendWebMessage(json); }
            catch (Exception ex)
            {
                LogFirst("send: " + ex.Message);
                lock (_gate) { if (_created) _created = false; _queue.Add(json); }
            }
        }

        private void Flush()
        {
            string[] batch;
            lock (_gate)
            {
                _created = true;
                batch = _queue.ToArray();
                _queue.Clear();
            }
            foreach (var json in batch)
            {
                try { _win.SendWebMessage(json); } catch (Exception ex) { LogFirst("flush: " + ex.Message); }
            }
            if (batch.Length > 0) Log.Write("очередь страницы: отправлено " + batch.Length);
        }

        private void LogFirst(string line)
        {
            if (_sendFails++ < 5) Log.Write(line);
        }

        /// <summary>Конверт ответа: поля результата рядом с t/id — при новой fs-операции ключи не переписываем.</summary>
        private void SendReply(string id, object result)
        {
            JsonObject node;
            try { node = JsonSerializer.SerializeToNode(result)?.AsObject() ?? new JsonObject(); }
            catch { node = new JsonObject { ["ok"] = false, ["err"] = "не сериализуется ответ" }; }
            node["t"] = "reply";
            node["id"] = id ?? "";
            if (!node.ContainsKey("ok")) node["ok"] = false;
            Send(node);
        }

        /* -------------------------------------------------------------- входящие */

        private void OnMessage(object sender, string raw)
        {
            JsonElement msg;
            try { msg = JsonDocument.Parse(raw).RootElement; } catch { return; }
            // Страница может прислать объект или JSON-строку — разбираем оба (Photino отдаёт строку).
            if (msg.ValueKind == JsonValueKind.String)
            {
                try { msg = JsonDocument.Parse(msg.GetString()).RootElement; } catch { return; }
            }
            if (msg.ValueKind != JsonValueKind.Object) return;
            string t = Str(msg, "t");

            if (t == "save") { _ = Task.Run(() => SaveFile(Str(msg, "n"), Str(msg, "m"), Str(msg, "b"))); return; }
            if (t == "state") { UserState.Save(Str(msg, "j")); return; }
            if (t == "log")
            {
                // В WebView2 есть консоль браузера, в Photino — нет: строки страницы пишем в свой лог.
                string m = Str(msg, "m");
                if (!string.IsNullOrWhiteSpace(m)) Log.Write("страница: " + m);
                return;
            }
            if (t == "open") { OpenExternal(Str(msg, "u")); return; }
            if (t == "ready") { OnReady(msg); return; }
            if (t == "loaded") { Log.Write("страница забрала файл: " + Str(msg, "n") + " · ok=" + Field(msg, "ok")); return; }
            if (t == "selftest") { TakeReport(msg); return; }
            if (t == "fs") { _ = Task.Run(() => ReplyFs(msg)); return; }
            if (t == "proc") { _ = Task.Run(() => ReplyProc(msg)); return; }
            if (t == "upd") { _ = Task.Run(() => ReplyUpd(msg)); return; }
        }

        private void OnReady(JsonElement msg)
        {
            Log.Write("страница готова · boot=" + Field(msg, "boot") + " RUIN=" + Str(msg, "ru") + " ver=" + Str(msg, "ver"));
            _ready.TrySetResult(true);
        }

        private void TakeReport(JsonElement msg)
        {
            TaskCompletionSource<JsonObject> tcs;
            lock (_gate) tcs = _report;
            if (tcs == null) return;
            JsonObject rep = null;
            try { if (msg.TryGetProperty("report", out var r) && r.ValueKind == JsonValueKind.Object) rep = r.Deserialize<JsonObject>(); }
            catch { }
            if (rep != null) tcs.TrySetResult(rep);
        }

        /* ------------------------------------------------------------- операции */

        private async Task ReplyFs(JsonElement msg)
        {
            string id = Str(msg, "id") ?? "";
            string op = Str(msg, "op") ?? "";
            JsonElement a = msg.TryGetProperty("a", out var x) ? x : default;

            if (op == "pickFolder")
            {
                string picked = await PickFolderAsync();
                SendReply(id, picked == null
                    ? (object)new { ok = false, err = "папка не выбрана" }
                    : new { ok = true, path = picked });
                return;
            }
            if (op == "toolchain")
            {
                // mvn -v печатает JDK, на котором запущен сам Maven — это не всегда тот java, что в PATH.
                SendReply(id, new
                {
                    ok = true,
                    mvn = Proc.Capture("mvn", new[] { "-v" }, null),
                    java = Proc.Capture("java", new[] { "-version" }, null),
                    javaHome = Environment.GetEnvironmentVariable("JAVA_HOME") ?? "",
                    home = UserState.Dir,
                });
                return;
            }
            if (op == "open")
            {
                // Готовый jar из проекта: сначала отвечаем странице, потом отдаём байты — декомпилятор успевает включиться.
                object one;
                try { one = Workspace.Fs(op, a); }
                catch (Exception ex) { one = new { ok = false, err = "fs: " + ex.Message }; }
                SendReply(id, one);
                string file = ResultPath(one);
                if (!string.IsNullOrEmpty(file) && File.Exists(file)) LoadJar(file);
                return;
            }
            object result;
            try { result = Workspace.Fs(op, a); }
            catch (Exception ex)
            {
                result = new { ok = false, err = "fs: " + ex.Message };
                Log.Write("fs " + op + " упал: " + ex.Message);
            }
            SendReply(id, result);
        }

        private async Task ReplyProc(JsonElement msg)
        {
            string id = Str(msg, "id") ?? "";
            string op = Str(msg, "op") ?? "";
            JsonElement a = msg.TryGetProperty("a", out var x) ? x : default;
            if (op == "kill")
            {
                Proc.Kill(Str(msg, "key") ?? id);
                Send(new { t = "reply", id, ok = true });
                return;
            }
            await Proc.RunAsync(this, id, a);
        }

        private async Task ReplyUpd(JsonElement msg)
        {
            string id = Str(msg, "id") ?? "";
            string op = Str(msg, "op") ?? "";
            string repo = Str(msg, "repo") ?? "";
            JsonElement a = msg.TryGetProperty("a", out var x) ? x : default;
            object res;
            try
            {
                switch (op)
                {
                    case "check": res = await Updater.CheckAsync(repo, UpdBool(a, "beta"), UpdNum(a, "maxAgeHours", -1)); break;
                    case "pick": res = Updater.Pick(UpdArg(a, "tag"), repo); break;
                    case "pending": res = Updater.Pending(); break;
                    case "rollback":
                        res = new { ok = false, err = "авто-откат на Linux не настроен — верните Ruin-DE.exe.old руками, он рядом с программой" };
                        break;
                    case "status": res = Updater.Status(repo); break;
                    case "cancel": res = Updater.Cancel(); break;
                    case "open":
                        OpenExternal(Updater.Page);
                        res = Updater.Status(repo);
                        break;
                    case "download":
                    case "apply":
                        {
                            // Скачивать можно только файл для Linux: Windows-ассет тут не запустится,
                            // а «обновлено» на самом деле не работает. Подмена файла — тоже Windows
                            // (cmd-скрипт ждёт выхода процесса), на Linux её нет.
                            (bool linux, string asset) = LinuxAsset(repo);
                            if (op == "apply")
                                res = new { ok = false, err = "авто-установка на Linux не настроена — распакуйте скачанный архив в свою папку" };
                            else if (!linux)
                                res = new { ok = false, err = "в релизе нет файла для Linux (сейчас там «" + (string.IsNullOrEmpty(asset) ? "неизвестно" : asset) + "») — обновляйте вручную" };
                            else
                                res = await Updater.DownloadAsync(p => { Send(p); return Task.CompletedTask; }, repo);
                            break;
                        }
                    default: res = new { ok = false, err = "неизвестная операция: " + op }; break;
                }
            }
            catch (Exception ex)
            {
                res = new { ok = false, err = "обновления: " + ex.Message };
                Log.Write("upd " + op + " упал: " + ex.Message);
            }
            SendReply(id, res);
        }

        /// <summary>Есть ли в релизе сборка для Linux — по имени asset'а из снимка Updater.</summary>
        private static (bool, string) LinuxAsset(string repo)
        {
            try
            {
                using var doc = JsonDocument.Parse(JsonSerializer.Serialize(Updater.Status(repo)));
                string asset = doc.RootElement.TryGetProperty("asset", out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
                return (asset.IndexOf("linux", StringComparison.OrdinalIgnoreCase) >= 0, asset);
            }
            catch { return (false, ""); }
        }

        /// <summary>Поле path из ответа Workspace.Fs — reflection, потому что результат анонимный.</summary>
        private static string ResultPath(object one)
        {
            return one?.GetType().GetProperty("path")?.GetValue(one) as string;
        }

        /* ------------------------------------------------------------ сохранение */

        /// <summary>
        /// «Сохранить как»: диалог Photino ждём асинхронно. Если диалог недоступен (нет GTK-портала
        /// или сессии без ДБуса), пишем в Downloads и честно сообщаем путь — лучше файл не там, где
        /// просили, чем молчание.
        /// </summary>
        private async Task SaveFile(string name, string mime, string base64)
        {
            if (Interlocked.CompareExchange(ref _saving, 1, 0) != 0) return;
            try
            {
                if (string.IsNullOrWhiteSpace(name)) name = "ruin-de-export";
                name = SanitizeName(name);
                byte[] data;
                try { data = string.IsNullOrEmpty(base64) ? Array.Empty<byte>() : Convert.FromBase64String(base64); }
                catch { Log.Write("save: битый base64"); return; }

                if (!string.IsNullOrEmpty(AutoSaveDir))
                {
                    Directory.CreateDirectory(AutoSaveDir);
                    string auto = Unique(Path.Combine(AutoSaveDir, name));
                    File.WriteAllBytes(auto, data);
                    NotifySaved(auto);
                    return;
                }

                string target = null;
                try
                {
                    target = await _win.ShowSaveFileAsync("Сохранить экспорт",
                        Path.Combine(LastDir(name), name), FiltersFor(name));
                }
                catch (Exception ex)
                {
                    Log.Write("диалог сохранения недоступен: " + ex.Message + " — пишу в папку загрузок");
                    string dir = DownloadsDir();
                    try
                    {
                        Directory.CreateDirectory(dir);
                        target = Unique(Path.Combine(dir, name));
                    }
                    catch { target = null; }
                }
                if (string.IsNullOrEmpty(target)) return;

                File.WriteAllBytes(target, data);
                RememberDir(target);
                NotifySaved(target);
            }
            catch (Exception ex) { Log.Write("save: " + ex.Message); }
            finally { Interlocked.Exchange(ref _saving, 0); }
        }

        private void NotifySaved(string path)
        {
            Send(new { t = "saved", path });
            Log.Write("сохранено: " + path);
        }

        private static string SanitizeName(string name)
        {
            name = Path.GetFileName(name);
            foreach (char c in Path.GetInvalidFileNameChars()) name = name.Replace(c, '_');
            return string.IsNullOrEmpty(name) ? "ruin-de-export" : name;
        }

        private static string Unique(string path)
        {
            if (!File.Exists(path)) return path;
            string dir = Path.GetDirectoryName(path), stem = Path.GetFileNameWithoutExtension(path), ext = Path.GetExtension(path);
            for (int i = 1; i < 999; i++)
            {
                string cand = Path.Combine(dir, stem + " (" + i + ")" + ext);
                if (!File.Exists(cand)) return cand;
            }
            return path;
        }

        private static (string Name, string[] Extensions)[] FiltersFor(string fileName)
        {
            string ext = Path.GetExtension(fileName).TrimStart('.').ToLowerInvariant();
            return ext switch
            {
                "java" => new[] { ("Java-исходник", new[] { "*.java" }), ("Все файлы", new[] { "*.*" }) },
                "zip" => new[] { ("Архив zip", new[] { "*.zip" }), ("Все файлы", new[] { "*.*" }) },
                "txt" => new[] { ("Текст", new[] { "*.txt" }), ("Все файлы", new[] { "*.*" }) },
                _ => new[] { ("Все файлы", new[] { "*" }) },
            };
        }

        private static string LastDir(string fileName)
        {
            string ext = Path.GetExtension(fileName).ToLowerInvariant();
            string mem = Path.Combine(UserState.Dir, "last" + ext);
            try { if (File.Exists(mem)) { var d = File.ReadAllText(mem).Trim(); if (Directory.Exists(d)) return d; } } catch { }
            return DownloadsDir();
        }

        private static void RememberDir(string file)
        {
            try
            {
                string dir = Path.GetDirectoryName(file);
                string ext = Path.GetExtension(file).ToLowerInvariant();
                Directory.CreateDirectory(UserState.Dir);
                File.WriteAllText(Path.Combine(UserState.Dir, "last" + ext), dir ?? "");
            }
            catch { }
        }

        private static string DownloadsDir()
        {
            string xdg = Environment.GetEnvironmentVariable("XDG_DOWNLOAD_DIR");
            string home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            if (!string.IsNullOrWhiteSpace(xdg)) return xdg.Trim('"');
            string dl = Path.Combine(home, "Downloads");
            return Directory.Exists(dl) ? dl : home;
        }

        /* -------------------------------------------------------------- выбор папки */

        /// <summary>Диалог папки проекта. Возвращает путь и открывает её для fs-операций.</summary>
        private async Task<string> PickFolderAsync()
        {
            string last = RecentProjectDir();
            string start = !string.IsNullOrEmpty(last) && Directory.Exists(last) ? last
                : Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            string[] list;
            try { list = await _win.ShowOpenFolderAsync("Папка проекта — её содержимое приложение сможет читать и менять", start, false); }
            catch (Exception ex)
            {
                Log.Write("диалог папки: " + ex.Message);
                return null;
            }
            string picked = list != null && list.Length > 0 ? list[0] : null;
            if (string.IsNullOrEmpty(picked)) return null;
            Workspace.Grant(picked);
            RememberProjectDir(picked);
            Log.Write("папка проекта: " + picked);
            try { _win.SetTitle(Host.Title); } catch { }
            return FullOrNull(picked);
        }

        private static string FullOrNull(string p)
        {
            try { return Path.GetFullPath(p); } catch { return p; }
        }

        private static string ProjectFile => Path.Combine(UserState.Dir, "project.txt");

        public static string RecentProjectDir()
        {
            try { return File.Exists(ProjectFile) ? File.ReadAllText(ProjectFile).Trim() : null; } catch { return null; }
        }

        public static void RememberProjectDir(string dir)
        {
            try { Directory.CreateDirectory(UserState.Dir); File.WriteAllText(ProjectFile, dir ?? ""); } catch { }
        }

        /* ------------------------------------------------------------- загрузка jar */

        /// <summary>
        /// Байты уходят сообщением: аналога ExecuteScriptAsync нет, и страница забирает файл сама,
        /// когда RuinApp поднимется (очередь в linuxboot.js).
        /// </summary>
        public void LoadJar(string path)
        {
            try { Workspace.Grant(Path.GetDirectoryName(Path.GetFullPath(path))); } catch { }
            byte[] bytes;
            try { bytes = File.ReadAllBytes(path); }
            catch (Exception ex) { Log.Write("не прочитан: " + ex.Message); return; }
            try { _win.SetTitle(Host.Title + " — " + Path.GetFileName(path)); } catch { }
            Send(new { t = "loadBytes", n = Path.GetFileName(path), b = Convert.ToBase64String(bytes) });
            Log.Write("передан странице: " + bytes.Length + " байт · ждём t=loaded");
        }

        /* ------------------------------------------------------------------ ссылки */

        private void OpenExternal(string url)
        {
            if (string.IsNullOrWhiteSpace(url)) return;
            if (!Uri.TryCreate(url, UriKind.Absolute, out var u) ||
                !(u.Scheme == "http" || u.Scheme == "https" || u.Scheme == "mailto" || u.Scheme == "tg"))
            {
                Log.Write("ссылка проигнорирована: " + url);
                return;
            }
            foreach (var opener in new[] { "xdg-open", "gio", "kde-open5", "gnome-open" })
            {
                string exe = Workspace.FindExecutable(opener);
                if (exe == null) continue;
                try
                {
                    var psi = new ProcessStartInfo
                    {
                        FileName = exe,
                        UseShellExecute = false,
                        RedirectStandardOutput = false,
                        RedirectStandardError = false,
                    };
                    if (opener == "gio") psi.ArgumentList.Add("open");
                    psi.ArgumentList.Add(url);
                    Process.Start(psi);
                    Log.Write("открыл в браузере (" + opener + "): " + url);
                    return;
                }
                catch (Exception ex) { Log.Write("не открыл через " + opener + ": " + ex.Message); }
            }
            Log.Write("нечем открыть ссылку (нет xdg-open): " + url);
        }

        /* ---------------------------------------------------------------- selftest */

        private async Task SelfTestAsync()
        {
            var tcs = new TaskCompletionSource<JsonObject>(TaskCreationOptions.RunContinuationsAsynchronously);
            lock (_gate) _report = tcs;
            int secs = _opt.Seconds > 8 ? _opt.Seconds : 60;
            var clock = Stopwatch.StartNew();

            var problems = new List<string>();
            string jar = string.IsNullOrEmpty(_opt.JarPath) ? FindSampleJar() : _opt.JarPath;
            bool gotReport = false;

            bool alive = await Task.WhenAny(_ready.Task, Task.Delay(TimeSpan.FromSeconds(secs))) == _ready.Task;
            if (!alive) problems.Add("страница не сообщила о готовности за " + secs + " с — мост не поднялся");

            if (alive)
            {
                if (!string.IsNullOrEmpty(jar)) LoadJar(jar);
                Send(new
                {
                    t = "selftest",
                    started = DateTime.Now.ToString("s"),
                    jar = jar ?? "",
                    root = UserState.Dir,
                    outDir = AutoSaveDir ?? "",
                });
                gotReport = await Task.WhenAny(tcs.Task, Task.Delay(TimeSpan.FromSeconds(secs))) == tcs.Task;
                if (!gotReport) problems.Add("страница не прислала отчёт за " + secs + " с");
            }

            var rep = gotReport ? done2(tcs) : null;
            if (rep == null) rep = new JsonObject();
            var arr = new JsonArray();
            if (rep.TryGetPropertyValue("problems", out var p) && p is JsonArray pa) foreach (var x in pa.ToArray()) arr.Add(x?.DeepClone());
            foreach (var extra in problems) arr.Add(JsonValue.Create(extra));
            rep["problems"] = arr;
            bool pageOk = TryBool(rep, "ok");
            rep["ok"] = arr.Count == 0 && pageOk;
            rep["platform"] = "linux-x64 · " + RuntimeInformation.OSDescription;
            rep["version"] = Host.Version;
            rep["shell"] = "Photino";
            rep["html"] = _htmlPath;
            rep["jar"] = jar ?? "";
            rep["elapsedMs"] = clock.ElapsedMilliseconds;
            if (!string.IsNullOrEmpty(_opt.Shots)) AddNote(rep, "снимки", "Linux-оболочка не делает снимки окна — проверка только глазами пользователя");
            AddNote(rep, "сборка mvn", "реальная сборка проекта из самопроверки не запускалась — только toolchain");
            rep["finished"] = DateTime.Now.ToString("s");

            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(_opt.Out));
                File.WriteAllText(_opt.Out, JsonSerializer.Serialize(rep, new JsonSerializerOptions { WriteIndented = true }), new UTF8Encoding(false));
            }
            catch (Exception ex) { Log.Write("отчёт не записан: " + ex.Message); }

            int steps = rep.TryGetPropertyValue("steps", out var st) && st is JsonArray sa ? sa.Count : 0;
            Console.WriteLine("Ruin DE самопроверка (linux): " + (rep["ok"].GetValue<bool>() ? "ok" : "ЕСТЬ ПРОБЛЕМЫ") +
                              " · шагов " + steps + " · " + clock.ElapsedMilliseconds + " мс · отчёт " + _opt.Out);
            foreach (var x in arr) Console.WriteLine("  ! " + x);
            Log.Write("selftest: ok=" + rep["ok"].GetValue<bool>() + " шагов " + steps + " проблем " + arr.Count);

            _exit = rep["ok"].GetValue<bool>() ? 0 : 1;
            lock (_gate) _report = null;
            try { _win.Close(); } catch { }
        }

        private static JsonObject done2(TaskCompletionSource<JsonObject> tcs)
        {
            return tcs.Task.IsCompletedSuccessfully ? tcs.Task.Result : null;
        }

        private static bool TryBool(JsonObject o, string key)
        {
            try { return o != null && o.ContainsKey(key) && o[key]?.GetValueKind() == JsonValueKind.True; } catch { return false; }
        }

        private static void AddNote(JsonObject rep, string name, string value)
        {
            if (!rep.TryGetPropertyValue("notes", out var n)) return;
            (n as JsonArray)?.Add(new JsonObject { ["name"] = name, ["value"] = value });
        }

        private static string FindSampleJar()
        {
            string[] probes = { "Ruin-Watch", "FeatherPunish", "Ruin-RegenZone" };
            var dirs = new List<string>();
            string cur = AppContext.BaseDirectory;
            for (int i = 0; i < 9 && cur != null; i++) { dirs.Add(cur); cur = Path.GetDirectoryName(cur); }
            foreach (var d in dirs)
                foreach (var p in probes)
                {
                    var rel = Path.Combine(d, p, "release");
                    if (!Directory.Exists(rel)) continue;
                    var jar = Directory.GetFiles(rel, "*.jar").OrderBy(f => f.Length).FirstOrDefault();
                    if (jar != null) return jar;
                }
            return null;
        }

        /* ------------------------------------------------------------------ helpers */

        private static string Str(JsonElement obj, string key)
        {
            try { return obj.ValueKind == JsonValueKind.Object && obj.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null; }
            catch { return null; }
        }

        private static string Field(JsonElement obj, string key)
        {
            try { return obj.ValueKind == JsonValueKind.Object && obj.TryGetProperty(key, out var v) ? v.GetRawText() : ""; }
            catch { return ""; }
        }

        // Поля msg.a для обновлений: та же форма, что в Windows-оболочке, чтобы страница
        // слала один и тот же JSON в обе.
        private static string UpdArg(JsonElement a, string key)
        {
            try
            {
                if (a.ValueKind != JsonValueKind.Object || !a.TryGetProperty(key, out var v)) return "";
                return v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
            }
            catch { return ""; }
        }

        private static bool UpdBool(JsonElement a, string key)
        {
            try
            {
                if (a.ValueKind != JsonValueKind.Object || !a.TryGetProperty(key, out var v)) return false;
                if (v.ValueKind == JsonValueKind.True) return true;
                if (v.ValueKind == JsonValueKind.Number) return v.GetDouble() > 0;
                if (v.ValueKind == JsonValueKind.String) return (v.GetString() ?? "").Trim() == "1";
                return false;
            }
            catch { return false; }
        }

        private static double UpdNum(JsonElement a, string key, double dflt)
        {
            try
            {
                if (a.ValueKind != JsonValueKind.Object || !a.TryGetProperty(key, out var v)) return dflt;
                if (v.ValueKind == JsonValueKind.Number) return v.GetDouble();
                if (v.ValueKind == JsonValueKind.String &&
                    double.TryParse(v.GetString(), System.Globalization.NumberStyles.Float,
                        System.Globalization.CultureInfo.InvariantCulture, out double d)) return d;
                return dflt;
            }
            catch { return dflt; }
        }
    }

    /* ==================================================================== диск */

    /// <summary>
    /// Файловые операции. Пишем и читаем только внутри папок, которые показали в этом сеансе,
    /// — набор операций и поля ответов совпадают с Windows-оболочкой, различается только
    /// нормализация путей: здесь они case-sensitive и с одним разделителем.
    /// </summary>
    internal static class Workspace
    {
        private static readonly HashSet<string> Granted = new(StringComparer.Ordinal);
        private static readonly object Gate = new();

        public const long MaxText = 4_000_000;

        public static void Grant(string dir)
        {
            try
            {
                if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir)) return;
                lock (Gate) Granted.Add(Norm(dir));
            }
            catch { }
        }

        public static bool GrantedAny(string dir)
        {
            try
            {
                string full = Norm(dir);
                lock (Gate)
                {
                    foreach (var g in Granted)
                        if (full == g || full.StartsWith(g + "/")) return true;
                }
            }
            catch { }
            return false;
        }

        public static int GrantCount { get { lock (Gate) return Granted.Count; } }

        private static string Norm(string p)
        {
            string s = (p ?? "").Replace('\\', '/');
            try { s = Path.GetFullPath(s); } catch { return s; }
            s = s.Replace('\\', '/');
            return s.Length > 1 ? s.TrimEnd('/') : s;
        }

        private static string Rel(string root, string full)
        {
            string r = full.Length > root.Length ? full.Substring(root.Length + 1) : "";
            return r.Replace('\\', '/');
        }

        private static string Arg(JsonElement a, string key)
        {
            try { return a.ValueKind == JsonValueKind.Object && a.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null; }
            catch { return null; }
        }

        public static object Fs(string op, JsonElement a)
        {
            switch (op)
            {
                case "granted":
                    {
                        string probe = Arg(a, "root");
                        return new { ok = true, exists = probe != null && GrantedAny(probe) };
                    }
                case "which":
                    {
                        string name = Arg(a, "name") ?? "";
                        string found = FindExecutable(name);
                        return found == null ? (object)new { ok = false, err = "не найден в PATH: " + name }
                                             : new { ok = true, path = found };
                    }
            }

            string rootDir = Arg(a, "root");
            if (string.IsNullOrWhiteSpace(rootDir)) return new { ok = false, err = "не указана папка проекта" };
            string root;
            try { root = Norm(rootDir); } catch { return new { ok = false, err = "некорректный путь" }; }
            if (!Directory.Exists(root)) return new { ok = false, err = "нет папки: " + root };
            if (!GrantedAny(root)) return new { ok = false, err = "папка не выбрана в этом сеансе: " + root };

            string rel = Arg(a, "path") ?? "";
            string full;
            try { full = Norm(Path.IsPathRooted(rel) ? rel : Path.Combine(root, rel)); }
            catch { return new { ok = false, err = "некорректный путь" }; }
            if (full != root && !full.StartsWith(root + "/"))
                return new { ok = false, err = "вне папки проекта" };

            switch (op)
            {
                case "exists":
                    {
                        bool isDir = Directory.Exists(full);
                        bool isFile = !isDir && File.Exists(full);
                        return new { ok = true, exists = isDir || isFile, dir = isDir, size = isFile ? new FileInfo(full).Length : 0L };
                    }
                case "open":
                    {
                        if (!File.Exists(full)) return new { ok = false, err = "нет файла: " + Rel(root, full) };
                        return new { ok = true, path = full, size = new FileInfo(full).Length };
                    }
                case "list":
                    {
                        if (!Directory.Exists(full)) return new { ok = false, err = "нет папки: " + Rel(root, full) };
                        var items = new List<(string name, string path, bool dir, long size)>();
                        foreach (var d in SafeDirs(full)) items.Add((Path.GetFileName(d), Rel(root, d), true, 0));
                        foreach (var f in SafeFiles(full))
                        {
                            long len = 0;
                            try { len = new FileInfo(f).Length; } catch { }
                            items.Add((Path.GetFileName(f), Rel(root, f), false, len));
                        }
                        // Папки первыми: дерево читается как в файловом менеджере.
                        items.Sort((x, y) =>
                        {
                            if (x.dir != y.dir) return x.dir ? -1 : 1;
                            return string.Compare(x.name, y.name, StringComparison.Ordinal);
                        });
                        return new
                        {
                            ok = true,
                            entries = items.Select(i => new { name = i.name, path = i.path, dir = i.dir, size = i.size }).ToList(),
                            path = Rel(root, full),
                        };
                    }
                case "read":
                    {
                        if (!File.Exists(full)) return new { ok = false, err = "нет файла: " + Rel(root, full) };
                        var info = new FileInfo(full);
                        if (info.Length > MaxText)
                        {
                            var head = new byte[MaxText];
                            using (var fs = File.OpenRead(full)) { int n = fs.Read(head, 0, head.Length); }
                            return new { ok = true, text = Encoding.UTF8.GetString(head), size = info.Length, truncated = true };
                        }
                        return new { ok = true, text = File.ReadAllText(full, Encoding.UTF8), size = info.Length, truncated = false };
                    }
                case "write":
                    {
                        string text = Arg(a, "text") ?? "";
                        if (Encoding.UTF8.GetByteCount(text) > MaxText) return new { ok = false, err = "файл больше 4 МБ" };
                        try { Directory.CreateDirectory(Path.GetDirectoryName(full)); } catch { }
                        // Через временный файл: упавшая запись не должна оставлять обрезанный исходник.
                        string tmp = full + ".ruin-tmp";
                        File.WriteAllText(tmp, text, new UTF8Encoding(false));
                        if (File.Exists(full)) File.Replace(tmp, full, null);
                        else File.Move(tmp, full);
                        return new { ok = true, path = Rel(root, full), size = new FileInfo(full).Length };
                    }
                case "mkdir":
                    {
                        Directory.CreateDirectory(full);
                        return new { ok = true, path = Rel(root, full) };
                    }
            }
            return new { ok = false, err = "неизвестная fs-операция: " + op };
        }

        private static IEnumerable<string> SafeDirs(string dir)
        {
            try { return Directory.GetDirectories(dir).Where(d => !Hidden(d)).OrderBy(d => d, StringComparer.Ordinal); }
            catch { return Enumerable.Empty<string>(); }
        }

        private static IEnumerable<string> SafeFiles(string dir)
        {
            try { return Directory.GetFiles(dir).Where(f => !Hidden(f)).OrderBy(f => f, StringComparer.Ordinal); }
            catch { return Enumerable.Empty<string>(); }
        }

        /// <summary>В Unix скрытым считается файл с точкой: FileAttributes.Hidden тут ничего не скажет.</summary>
        private static bool Hidden(string path)
        {
            try { return Path.GetFileName(path).StartsWith("."); } catch { return false; }
        }

        /// <summary>Ищем утилиту в PATH и проверяем бит выполнения — иначе Process.Start даст «Permission denied».</summary>
        public static string FindExecutable(string name)
        {
            if (string.IsNullOrWhiteSpace(name)) return null;
            try
            {
                if (Path.IsPathRooted(name) && CanRun(name)) return Norm(name);
                string path = Environment.GetEnvironmentVariable("PATH") ?? "";
                foreach (var raw in path.Split(':'))
                {
                    string d = raw.Trim().Trim('"');
                    if (d.Length == 0) continue;
                    string one;
                    try
                    {
                        one = Path.Combine(d, name);
                        if (File.Exists(one) && CanRun(one)) return Norm(one);
                    }
                    catch { continue; }
                }
            }
            catch { }
            return null;
        }

        private static bool CanRun(string file)
        {
            try
            {
                var info = new FileInfo(file);
                if (!info.Exists) return false;
                // Mono/.NET на Unix отдаёт UnixFileMode; если права не читнулись — верим File.Exists.
                var mode = File.GetUnixFileMode(file);
                return (mode & (UnixFileMode.UserExecute | UnixFileMode.GroupExecute | UnixFileMode.OtherExecute)) != 0;
            }
            catch
            {
                return false;
            }
        }
    }

    /* ================================================================= запуск команд */

    /// <summary>
    /// Сборочные команды. Разрешён короткий список утилит: страница живёт в том же процессе,
    /// и запускать «что угодно» мы не хотим.
    /// </summary>
    internal static class Proc
    {
        private static readonly Dictionary<string, Process> Running = new();
        private static readonly object Gate = new();

        private static readonly string[] Allowed = { "mvn", "java", "jar", "javap", "git" };

        public static bool IsAllowed(string name)
        {
            string n = (name ?? "").Trim().ToLowerInvariant();
            n = Path.GetFileNameWithoutExtension(n);
            foreach (var a in Allowed)
                if (string.Equals(Path.GetFileNameWithoutExtension(a), n, StringComparison.OrdinalIgnoreCase)) return true;
            return false;
        }

        public static void Kill(string key)
        {
            try
            {
                Process p = null;
                lock (Gate) if (Running.TryGetValue(key, out p)) Running.Remove(key);
                if (p != null && !p.HasExited) p.Kill(true);
            }
            catch (Exception ex) { Log.Write("proc kill: " + ex.Message); }
        }

        public static async Task RunAsync(Shell shell, string id, JsonElement a)
        {
            string key = id;
            try
            {
                string file = Str(a, "file") ?? "";
                string root = Str(a, "root") ?? "";
                if (!IsAllowed(file)) { shell.Send(new { t = "reply", id, ok = false, err = "команда не в списке разрешённых: " + file }); return; }
                if (!Workspace.GrantedAny(root)) { shell.Send(new { t = "reply", id, ok = false, err = "папка не выбрана в этом сеансе" }); return; }
                string exe = Workspace.FindExecutable(file);
                if (exe == null) { shell.Send(new { t = "reply", id, ok = false, err = "не найден в PATH: " + file }); return; }

                var args = new List<string>();
                if (a.ValueKind == JsonValueKind.Object && a.TryGetProperty("args", out var aj) && aj.ValueKind == JsonValueKind.Array)
                    foreach (var item in aj.EnumerateArray())
                        if (item.ValueKind == JsonValueKind.String) args.Add(item.GetString());
                        else args.Add(item.GetRawText());

                var psi = new ProcessStartInfo
                {
                    FileName = exe,
                    WorkingDirectory = root,
                    UseShellExecute = false,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    StandardOutputEncoding = Encoding.UTF8,
                    StandardErrorEncoding = Encoding.UTF8,
                };
                foreach (var s in args) psi.ArgumentList.Add(s);

                var p = new Process { StartInfo = psi, EnableRaisingEvents = true };
                int seen = 0;
                p.OutputDataReceived += (_, e) => { if (e.Data != null) { Interlocked.Increment(ref seen); shell.Send(new { t = "proc", id, stream = "out", data = e.Data }); } };
                p.ErrorDataReceived += (_, e) => { if (e.Data != null) { Interlocked.Increment(ref seen); shell.Send(new { t = "proc", id, stream = "err", data = e.Data }); } };
                if (!p.Start()) { shell.Send(new { t = "reply", id, ok = false, err = "не удалось запустить " + exe }); return; }
                lock (Gate) Running[key] = p;
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                Log.Write("proc: " + exe + " " + string.Join(" ", args) + " в " + root);

                int timeout = 0;
                if (a.TryGetProperty("timeoutMs", out var tv) && tv.ValueKind == JsonValueKind.Number) timeout = tv.GetInt32();
                var until = timeout > 0 ? DateTime.UtcNow.AddMilliseconds(timeout) : DateTime.MaxValue;
                while (!p.HasExited)
                {
                    if (DateTime.UtcNow > until) { Kill(key); break; }
                    await Task.Delay(60);
                }
                await Task.Run(() => { try { p.WaitForExit(); } catch { } });
                int code = 0;
                try { code = p.ExitCode; } catch { }
                lock (Gate) Running.Remove(key);
                Log.Write("proc итог: " + Path.GetFileName(exe) + " код " + code + " · строк вывода " + seen);
                shell.Send(new { t = "reply", id, ok = code == 0, code, stream = "done" });
            }
            catch (Exception ex)
            {
                Log.Write("proc упал: " + ex.Message);
                shell.Send(new { t = "reply", id, ok = false, err = ex.Message });
            }
        }

        /// <summary>Синхронный запуск для «кто у меня стоит» — пара секунд на mvn -v.</summary>
        public static string Capture(string file, IEnumerable<string> args, string workDir, int ms = 20000)
        {
            try
            {
                string exe = Workspace.FindExecutable(file);
                if (exe == null) return null;
                var psi = new ProcessStartInfo
                {
                    FileName = exe,
                    UseShellExecute = false,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    StandardOutputEncoding = Encoding.UTF8,
                    StandardErrorEncoding = Encoding.UTF8,
                };
                if (!string.IsNullOrWhiteSpace(workDir) && Directory.Exists(workDir)) psi.WorkingDirectory = workDir;
                foreach (var s in args ?? Enumerable.Empty<string>()) psi.ArgumentList.Add(s);
                using var p = Process.Start(psi);
                string so = p.StandardOutput.ReadToEnd();
                string se = p.StandardError.ReadToEnd();
                if (!p.WaitForExit(ms)) { try { p.Kill(true); } catch { } }
                return (so + "\n" + se).Trim();
            }
            catch (Exception ex)
            {
                Log.Write("proc capture " + file + ": " + ex.Message);
                return null;
            }
        }

        private static string Str(JsonElement e, string key)
        {
            try { return e.ValueKind == JsonValueKind.Object && e.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null; }
            catch { return null; }
        }
    }

    /* =================================================================== обновления */

    /// <summary>
    /// Канал обновлений из консоли (--update). Подмену файла он не делает: cmd-подменщик
    /// остаётся Windows-дорожкой, и честно сказать «распакуйте архив» лучше, чем показывать
    /// несуществующий прогресс.
    /// </summary>
    internal static class UpdateCli
    {
        public static int Run(Options o)
        {
            if (!string.IsNullOrWhiteSpace(o.UpdateApi)) Environment.SetEnvironmentVariable("RUIN_UPDATE_API", o.UpdateApi);
            if (!string.IsNullOrWhiteSpace(o.UpdateRepo)) Environment.SetEnvironmentVariable("RUIN_UPDATE_REPO", o.UpdateRepo);

            var check = Updater.CheckAsync(o.UpdateRepo).GetAwaiter().GetResult();
            string json = JsonSerializer.Serialize(check, new JsonSerializerOptions { WriteIndented = true });
            Console.WriteLine(json);
            Log.Write("update check: " + Snip(json));

            if (o.UpdateCheckOnly) return 0;
            if (o.UpdateApply)
            {
                Console.WriteLine("Ruin DE: авто-установка на Linux не настроена — скачайте архив со страницы релиза и распакуйте в свою папку.");
                Log.Write("update apply: отказ (нет подменщика на Linux)");
                return 2;
            }
            (bool linux, string asset) = LinuxAsset(o.UpdateRepo);
            if (!linux)
            {
                Console.WriteLine("Ruin DE: в релизе нет файла для Linux (сейчас там «" + (string.IsNullOrEmpty(asset) ? "неизвестно" : asset) + "») — скачивание пропущено.");
                return 2;
            }
            var dl = Updater.DownloadAsync(p =>
            {
                Console.WriteLine("  · " + Field(p, "state") + " " + Field(p, "pct"));
                return Task.CompletedTask;
            }, o.UpdateRepo).GetAwaiter().GetResult();
            Console.WriteLine(JsonSerializer.Serialize(dl, new JsonSerializerOptions { WriteIndented = true }));
            Console.WriteLine("Ruin DE: файл лежит в " + Updater.UpdateDir + " — распакуйте и запустите его.");
            return 0;
        }

        private static (bool, string) LinuxAsset(string repo)
        {
            try
            {
                using var doc = JsonDocument.Parse(JsonSerializer.Serialize(Updater.Status(repo)));
                string asset = doc.RootElement.TryGetProperty("asset", out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
                return (asset.IndexOf("linux", StringComparison.OrdinalIgnoreCase) >= 0, asset);
            }
            catch { return (false, ""); }
        }

        private static string Field(object o, string key)
        {
            try
            {
                using var d = JsonDocument.Parse(JsonSerializer.Serialize(o));
                return d.RootElement.TryGetProperty(key, out var v) ? v.GetRawText() : "";
            }
            catch { return ""; }
        }

        private static string Snip(string s)
        {
            s = (s ?? "").Replace("\n", " ");
            return s.Length <= 300 ? s : s.Substring(0, 300) + "…";
        }
    }

    /* ================================================================== сервисы */

    /// <summary>
    /// Одна строка в log.txt внутри папки данных (~/.local/share/RuinDE) — чтобы понимать, что
    /// увидела оболочка. Пишем в UserState.Dir, а не в жёсткий путь: прогоны с --data не должны
    /// засорять настоящую папку программы.
    /// </summary>
    internal static class Log
    {
        private static readonly object Gate = new();

        public static void Write(string line)
        {
            try
            {
                string dir = UserState.Dir;
                Directory.CreateDirectory(dir);
                lock (Gate)
                {
                    File.AppendAllText(Path.Combine(dir, "log.txt"),
                        DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + line + Environment.NewLine);
                }
            }
            catch { /* лог не должен ронять приложение */ }
        }
    }

    /// <summary>Версия и заголовок — из атрибутов сборки, чтобы не расходиться с csproj.</summary>
    internal static class Host
    {
        public static string Version
        {
            get
            {
                var asm = Assembly.GetExecutingAssembly();
                string v = null;
                foreach (var a in asm.GetCustomAttributes<AssemblyInformationalVersionAttribute>()) v = a.InformationalVersion;
                int plus = v?.IndexOf('+') ?? -1;
                if (plus > 0) v = v.Substring(0, plus);
                if (string.IsNullOrWhiteSpace(v)) v = asm.GetName().Version?.ToString(3) ?? "0.0.0";
                return v.Trim();
            }
        }

        public static string Title => "Ruin DE [ Beta ] · " + Version;
    }

    /// <summary>Настройки страницы: settings.json в папке данных — одна JSON-строка целиком.</summary>
    internal static class UserState
    {
        public static string Dir = Program.DefaultDataDir();

        private static string FilePath => Path.Combine(Dir, "settings.json");

        public static string Load()
        {
            try { return File.Exists(FilePath) ? File.ReadAllText(FilePath) : null; } catch { return null; }
        }

        public static void Save(string json)
        {
            if (string.IsNullOrWhiteSpace(json) || json.Length > 200_000) return;
            try
            {
                using (JsonDocument.Parse(json)) { }
                Directory.CreateDirectory(Dir);
                File.WriteAllText(FilePath, json, new UTF8Encoding(false));
                Log.Write("настройки сохранены: " + json.Length + " символов");
            }
            catch (Exception ex) { Log.Write("настройки не записаны: " + ex.Message); }
        }
    }

    /// <summary>Размер и положение окна переживают перезапуск (в Windows-версии — то же поведение).</summary>
    internal static class WindowMemory
    {
        private static string FilePath => Path.Combine(UserState.Dir, "window.txt");

        public static (int left, int top, int width, int height, bool max) Restore()
        {
            var def = (0, 0, 1440, 900, false);
            try
            {
                if (!File.Exists(FilePath)) return def;
                var p = File.ReadAllText(FilePath).Split(',');
                if (p.Length < 4) return def;
                int left = int.Parse(p[0], CultureInfo.InvariantCulture);
                int top = int.Parse(p[1], CultureInfo.InvariantCulture);
                int w = int.Parse(p[2], CultureInfo.InvariantCulture);
                int h = int.Parse(p[3], CultureInfo.InvariantCulture);
                if (w < 640 || h < 400) return def;
                bool max = p.Length > 4 && p[4].Trim() == "max";
                return (left, top, w, h, max);
            }
            catch { return def; }
        }

        public static void Remember(PhotinoWindow win)
        {
            if (win == null) return;
            try
            {
                int w = win.Width, h = win.Height;
                if (w < 200 || h < 150) return;                    // свернутое окно в память класть незачем
                Directory.CreateDirectory(UserState.Dir);
                File.WriteAllText(FilePath,
                    win.Left + "," + win.Top + "," + w + "," + h + "," + (win.Maximized ? "max" : "normal"));
            }
            catch { }
        }
    }

    /// <summary>Встроенные ресурсы: собранная страница, Linux-бутстрап и иконка.</summary>
    internal static class Embedded
    {
        private static string Read(string suffix)
        {
            var asm = Assembly.GetExecutingAssembly();
            foreach (var res in asm.GetManifestResourceNames())
            {
                if (!res.EndsWith(suffix, StringComparison.OrdinalIgnoreCase)) continue;
                using var s = asm.GetManifestResourceStream(res);
                if (s == null) continue;
                using var r = new StreamReader(s, Encoding.UTF8);
                return r.ReadToEnd();
            }
            return null;
        }

        public static string Html
        {
            get
            {
                string html = Read("ruinde.web.html");
                if (string.IsNullOrEmpty(html))
                    throw new InvalidOperationException("В сборке не найден встроенный HTML. Соберите страницу (node build.js) до dotnet publish.");
                return html;
            }
        }

        public static string Boot
        {
            get
            {
                string js = Read("ruinde.linux.boot.js");
                if (string.IsNullOrEmpty(js))
                    throw new InvalidOperationException("В сборке не найден linuxboot.js — страница останется без моста window.RUIN.");
                return js;
            }
        }

        public static byte[] IconPng
        {
            get
            {
                var asm = Assembly.GetExecutingAssembly();
                foreach (var res in asm.GetManifestResourceNames())
                {
                    if (!res.EndsWith("ruinde.icon.png", StringComparison.OrdinalIgnoreCase)) continue;
                    using var s = asm.GetManifestResourceStream(res);
                    if (s == null) return null;
                    using var ms = new MemoryStream();
                    s.CopyTo(ms);
                    return ms.ToArray();
                }
                return null;
            }
        }
    }

    /// <summary>Photino берёт иконку из файла, поэтому PNG распакуется в папку данных.</summary>
    internal static class Icon
    {
        public static string Unpack()
        {
            try
            {
                byte[] data = Embedded.IconPng;
                if (data == null || data.Length == 0) return null;
                string p = Path.Combine(UserState.Dir, "ruin.png");
                var info = new FileInfo(p);
                if (!info.Exists || info.Length != data.Length)
                {
                    Directory.CreateDirectory(UserState.Dir);
                    File.WriteAllBytes(p, data);
                }
                return p;
            }
            catch (Exception ex)
            {
                Log.Write("иконка: " + ex.Message);
                return null;
            }
        }
    }

}
