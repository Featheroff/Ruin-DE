/*
 * Ruin DE [ Beta ] — оболочка .exe.
 *
 * Что здесь:
 *   1) WinForms-окно с WebView2 на всю поверхность. Внутри — тот же Ruin-DE.html,
 *      что открывается в браузере: он встраивается в exe как ресурс и при старте
 *      распакуется в %LOCALAPPDATA%\RuinDE\web (свежая копия, если содержимое изменилось).
 *   2) Мост JS <-> C# (window.RUIN): экспорт .java / .zip уходит не в «скачать из
 *      браузера», а в нативный диалог «Сохранить как».
 *   3) jar/war/zip/class можно передать аргументом или «Открыть с помощью» — файл
 *      дочитывается в память и подсовывается странице.
 *   4) --selftest: скрытое окно, открыть jar, прогнать проверку, писать JSON-отчёт
 *      и выходить с кодом 0/1. Нужен, чтобы собирать exe без веры «на глаз».
 *
 * Разбор jar работает локально, без сервера. Наружу оболочка ходит ровно одним
 * путём — канал обновлений (Updater.cs): GET к api.github.com за манифестом релиза
 * и скачивание самого exe по прямой ссылке. Ничего о пользователе, о файлах и о
 * серверах туда не уходит; отключается это в настройках.
 */

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace RuinDE
{
    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);

            var opt = Options.Parse(args);
            // Папку данных определяем до первой строки лога: иначе тестовые прогоны
            // с --data писали бы свой «старт» в настоящую %LOCALAPPDATA%\RuinDE.
            if (!string.IsNullOrEmpty(opt.DataDir)) UserState.Dir = opt.DataDir;
            Log.Write($"старт: args=[{string.Join(" | ", args)}] jar={(opt.JarPath ?? "нет")} selftest={opt.SelfTest}");
            if (!string.IsNullOrWhiteSpace(opt.UpdateApi)) Environment.SetEnvironmentVariable("RUIN_UPDATE_API", opt.UpdateApi);
            if (!string.IsNullOrWhiteSpace(opt.UpdateRepo)) Environment.SetEnvironmentVariable("RUIN_UPDATE_REPO", opt.UpdateRepo);
            Updater.ApplyArgs = opt.UpdateRestart != null ? opt.UpdateRestart
                : (string.IsNullOrEmpty(opt.JarPath) ? "" : "\"" + opt.JarPath + "\"");
            var shell = new Shell(opt);

            if (opt.SelfTest)
            {
                return shell.RunSelfTest(opt);
            }
            if (opt.Update)
            {
                return UpdateTest.Run(opt);
            }

            Application.Run(shell.CreateForm(opt));
            return 0;
        }
    }

    internal sealed class Options
    {
        public bool SelfTest;
        public bool ProjBuild;
        public bool Hidden;
        public string JarPath;
        public string Out;
        public string DataDir;
        public string Shots;
        public int Seconds = 25;
        public bool Update;
        public bool UpdateApply;
        public bool UpdateCheckOnly;
        public string Expect = "";
        public string UpdateRepo = "";
        public string UpdateApi = "";
        /// <summary>Чем перезапустить exe после подмены (для --update-apply).</summary>
        public string UpdateRestart;

        public static Options Parse(string[] args)
        {
            var o = new Options();
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                string L = a.ToLowerInvariant();
                if (L == "--selftest") { o.SelfTest = true; continue; }
                if (L == "--projbuild") { o.ProjBuild = true; continue; }
                if (L == "--hidden") { o.Hidden = true; continue; }
                if (L == "--out" && i + 1 < args.Length) { o.Out = args[++i]; continue; }
                if (L == "--data" && i + 1 < args.Length) { o.DataDir = args[++i]; continue; }
                if (L == "--shots" && i + 1 < args.Length) { o.Shots = Path.GetFullPath(args[++i]); o.SelfTest = true; continue; }
                if (L == "--seconds" && i + 1 < args.Length) { int.TryParse(args[++i], out o.Seconds); continue; }
                // Живая проверка канала обновлений: без окна, свой манифест и свой адрес.
                if (L == "--update") { o.Update = true; continue; }
                if (L == "--update-check") { o.Update = true; o.UpdateCheckOnly = true; continue; }
                if (L == "--update-apply") { o.Update = true; o.UpdateApply = true; continue; }
                if (L == "--expect" && i + 1 < args.Length) { o.Expect = args[++i]; continue; }
                if (L == "--repo" && i + 1 < args.Length) { o.UpdateRepo = args[++i]; o.Update = true; continue; }
                if (L == "--api" && i + 1 < args.Length) { o.UpdateApi = args[++i]; o.Update = true; continue; }
                if (L == "--restart" && i + 1 < args.Length) { o.UpdateRestart = args[++i]; continue; }
                if (a.StartsWith("--")) continue;
                if (File.Exists(a)) { o.JarPath = Path.GetFullPath(a); }
            }
            if (o.SelfTest && string.IsNullOrEmpty(o.Out))
            {
                o.Out = Path.Combine(Path.GetTempPath(), "ruin-de-selftest.json");
            }
            return o;
        }
    }

    internal sealed class Shell
    {
        private readonly Options _opt;
        private WebView2 _view;
        private Form _form;
        private string _webDir;
        private string _htmlPath;
        private TaskCompletionSource<bool> _ready = new TaskCompletionSource<bool>();
        private bool _savingDialog;

        /// <summary>Если задан — экспорт пишется туда без диалога (нужно для --selftest).</summary>
        public string AutoSaveDir;

        /// <summary>Каталог, куда самопроверка раскладывает сгенерированный проект.</summary>
        public static string SelfTestProjDir => Path.Combine(Path.GetTempPath(), "RuinDE-selftest-proj");

        public Shell(Options opt) { _opt = opt; }

        /* ------------------------------------------------------------------- запуск */

        public Form CreateForm(Options opt)
        {
            var form = new Form
            {
                Text = Host.Title,
                StartPosition = FormStartPosition.CenterScreen,
                ClientSize = new System.Drawing.Size(1440, 900),
                MinimumSize = new System.Drawing.Size(900, 560),
                BackColor = System.Drawing.Color.FromArgb(244, 246, 250),
            };
            if (IconLoader.TryLoad(out var icon)) form.Icon = icon;

            _form = form;
            _view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = form.BackColor };
            _uiTid = Environment.CurrentManagedThreadId;
            form.Controls.Add(_view);
            WindowMemory.Restore(form);
            form.ResizeEnd += (_, __) => WindowMemory.Remember(form);
            form.Move += (_, __) => WindowMemory.Remember(form);
            form.FormClosed += (_, __) => WindowMemory.Remember(form);
            form.Shown += async (_, __) => await InitAsync(opt.JarPath);
            return form;
        }

        private async Task InitAsync(string jarPath)
        {
            LayoutHtml();
            var env = await CoreWebView2Environment.CreateAsync(
                null, Path.Combine(_webDir, "..", "EBWebView"), null);
            await _view.EnsureCoreWebView2Async(env);

            var core = _view.CoreWebView2;
            var settings = core.Settings;
            // DevTools выключены полностью: AreDevToolsEnabled убирает и F12, и «Просмотреть» из меню,
            // AreBrowserAcceleratorKeysEnabled — браузерные клавиши (F5, Ctrl+P, Ctrl+U, F12 как у браузера).
            settings.AreDevToolsEnabled = false;
            settings.AreDefaultContextMenusEnabled = true;
            settings.IsZoomControlEnabled = true;
            settings.IsStatusBarEnabled = false;
            try { settings.IsSwipeNavigationEnabled = false; } catch { /* старая версия SDK */ }
            try { settings.AreBrowserAcceleratorKeysEnabled = false; } catch { /* нет SDK 1.0.1245+ */ }

            await core.AddScriptToExecuteOnDocumentCreatedAsync(BootScript());
            Log.Write($"devtools={(settings.AreDevToolsEnabled ? "ВКЛ" : "выкл")} · версия оболочки {Host.Version}");
            core.WebMessageReceived += OnWebMessage;
            core.DownloadStarting += OnDownloadStarting;
            core.NewWindowRequested += (_, e) =>
            {
                e.Handled = true;
                OpenExternal(e.Uri);
            };
            // Ссылка без target="_blank" не должна уводить приложение с локальной страницы.
            core.NavigationStarting += (_, e) =>
            {
                if (!e.Uri.StartsWith("file:", StringComparison.OrdinalIgnoreCase))
                {
                    e.Cancel = true;
                    OpenExternal(e.Uri);
                }
            };

            core.Navigate(new Uri(_htmlPath).AbsoluteUri);
            core.NavigationCompleted += async (_, e) =>
            {
                if (!e.IsSuccess)
                {
                    MessageBox.Show(_form,
                        "Не удалось открыть встроенную страницу:\n" + _htmlPath + "\n\n" + e.WebErrorStatus,
                        "Ruin DE", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return;
                }
                _ready.TrySetResult(true);
                if (!string.IsNullOrEmpty(jarPath)) await LoadJarAsync(jarPath);
                else Log.Write("страница открыта, файл не передан");
            };
        }

        /// <summary>Скрипт, который виден странице до первого обращения к document: мост + настройки.</summary>
        private string BootScript()
        {
            var info = new
            {
                host = "Ruin DE.exe",
                app = Host.Version,
                devtools = false,
                data = UserState.Dir,
            };
            var sb = new StringBuilder(Bridge.BootJs);
            sb.Append("\nwindow.RUIN_ENV=").Append(JsonSerializer.Serialize(info)).Append(';');
            string state = UserState.Load();
            if (!string.IsNullOrWhiteSpace(state))
            {
                sb.Append("\nwindow.RUIN_STATE=").Append(JsonSerializer.Serialize(state)).Append(';');
            }
            return sb.ToString();
        }

        /* ------------------------------------------------------- распаковка страницы */

        private void LayoutHtml()
        {
            string root = _opt.DataDir
                ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "RuinDE");
            UserState.Dir = root;
            _webDir = Path.Combine(root, "web");
            Directory.CreateDirectory(_webDir);

            string html = Embedded.Html;
            _htmlPath = Path.Combine(_webDir, "index.html");
            string stamp = Sha(html);

            string old = null;
            try { if (File.Exists(_htmlPath)) old = File.ReadAllText(_htmlPath); } catch { old = null; }
            if (old == null || Sha(old) != stamp)
            {
                File.WriteAllText(_htmlPath, html, new UTF8Encoding(false));
            }
            File.WriteAllText(Path.Combine(_webDir, ".build"), stamp, new UTF8Encoding(false));
        }

        private static string Sha(string s)
        {
            using var sha = System.Security.Cryptography.SHA256.Create();
            return Convert.ToHexString(sha.ComputeHash(Encoding.UTF8.GetBytes(s)));
        }

        /* ------------------------------------------------------------- сообщения JS */

        private void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            JsonElement msg;
            try { msg = JsonDocument.Parse(e.WebMessageAsJson).RootElement; }
            catch { return; }
            // Страница может прислать объект (postMessage({...})) или JSON-строку — разбираем оба.
            if (msg.ValueKind == JsonValueKind.String)
            {
                try { msg = JsonDocument.Parse(msg.GetString()).RootElement; } catch { return; }
            }
            if (msg.ValueKind != JsonValueKind.Object) return;
            string t = Str(msg, "t");

            if (t == "save")
            {
                SaveTo(_form, Str(msg, "n"), Str(msg, "m"), Str(msg, "b"));
                return;
            }
            if (t == "state")
            {
                UserState.Save(Str(msg, "j"));
                return;
            }
            if (t == "log") return;
            if (t == "clip")
            {
                Clip.Put(Str(msg, "s"));
                return;
            }
            if (t == "fs")
            {
                _ = ReplyFs(msg);
                return;
            }
            if (t == "proc")
            {
                _ = ReplyProc(msg);
                return;
            }
            if (t == "upd")
            {
                _ = ReplyUpd(msg);
                return;
            }
        }

        /// <summary>
        /// Обновления. Итог — ответ на id, а прогресс идёт отдельными сообщениями t='upd':
        /// загрузка длится минуты, держать промис из-за каждой строчки нельзя.
        /// Страница слушает их через RUIN.on, поэтому чип в шапке живой и без своего запроса.
        /// </summary>
        private async Task ReplyUpd(JsonElement msg)
        {
            string id = Str(msg, "id") ?? "";
            string op = Str(msg, "op") ?? "";
            string repo = Str(msg, "repo") ?? "";
            object res;
            try
            {
                switch (op)
                {
                    case "check": res = await Updater.CheckAsync(repo); break;
                    case "download": res = await Updater.DownloadAsync(p => SendAsync(p), repo); break;
                    case "status": res = Updater.Status(repo); break;
                    case "cancel": res = Updater.Cancel(); break;
                    case "open":
                        OpenExternal(Updater.Page);
                        res = Updater.Status(repo);
                        break;
                    case "apply":
                        res = await Updater.ApplyAsync(Updater.ApplyArgs);
                        await SendReply(id, res);
                        if (Updater.State == "applied")
                        {
                            // Подменщик уже запустился и ждёт, пока система отпустит exe.
                            Log.Write("обновления: закрываемся, чтобы подменить exe");
                            await Task.Delay(300);
                            Environment.Exit(0);
                        }
                        return;
                    default: res = new { ok = false, err = "неизвестная операция: " + op }; break;
                }
            }
            catch (Exception ex)
            {
                res = new { ok = false, err = "обновления: " + ex.Message };
                Log.Write("upd " + op + " упал: " + ex.Message);
            }
            await SendReply(id, res);
        }

        /* --------------------------------------------- проектный мост: диск и процессы */

        /// <summary>
        /// Ответ на fs-запрос. Всё файловое — только внутри папок, которые показали в этом сеансе:
        /// страница не может прочитать произвольный путь, даже если в ней появится чужой код.
        /// </summary>
        private async Task ReplyFs(JsonElement msg)
        {
            string id = Str(msg, "id") ?? "";
            string op = Str(msg, "op") ?? "";
            JsonElement a = msg.TryGetProperty("a", out var x) ? x : default;
            if (op == "pickFolder")
            {
                // Диалог — на UI-потоке: иначе окно-владелец теряет модалку, и пользователь видит папку «ниоткуда».
                string picked = PickFolder();
                await SendReply(id, new { ok = picked != null, path = picked });
                return;
            }
            if (op == "toolchain")
            {
                // mvn -v печатает JDK, на котором запущен сам Maven — это не всегда тот java, что в PATH.
                var info = await Task.Run(() => (object)new
                {
                    ok = true,
                    mvn = Proc.Capture("mvn", new[] { "-v" }, null),
                    java = Proc.Capture("java", new[] { "-version" }, null),
                    javaHome = Environment.GetEnvironmentVariable("JAVA_HOME") ?? "",
                    home = UserState.Dir,
                });
                await SendReply(id, info);
                return;
            }
            if (op == "open")
            {
                // Готовый jar из проекта: сначала отвечаем странице, потом передаём байты — так декомпилятор успевает включиться.
                object one;
                try { one = await Task.Run(() => Workspace.Fs(op, a)); }
                catch (Exception ex) { one = new { ok = false, err = "fs: " + ex.Message }; }
                await SendReply(id, one);
                string file = one?.GetType().GetProperty("path")?.GetValue(one) as string;
                if (!string.IsNullOrEmpty(file) && File.Exists(file)) await LoadJarAsync(file);
                return;
            }
            object result;
            try
            {
                result = await Task.Run(() => Workspace.Fs(op, a));
            }
            catch (Exception ex)
            {
                result = new { ok = false, err = "fs: " + ex.Message };
                Log.Write("fs " + op + " упал: " + ex.Message);
            }
            await SendReply(id, result);
        }

        /// <summary>
        /// Конверт ответа: поля результата ложатся рядом с t/id, страница забирает их целиком.
        /// Так не нужно перечислять ключи руками при каждой новой fs-операции.
        /// </summary>
        private async Task SendReply(string id, object result)
        {
            var core = _view?.CoreWebView2;
            if (core == null) return;
            JsonObject payload;
            try { payload = JsonSerializer.SerializeToNode(result)?.AsObject() ?? new JsonObject(); }
            catch { payload = new JsonObject { ["ok"] = false, ["err"] = "не сериализуется ответ" }; }
            payload["t"] = "reply";
            payload["id"] = id;
            if (!payload.ContainsKey("ok")) payload["ok"] = false;
            try { await Exec("window.RUIN&&window.RUIN.onMessage(" + payload.ToJsonString() + ")"); }
            catch { /* страница закрылась посреди ответа */ }
        }

        /// <summary>Запуск mvn/java: вывод приходит потоком, итог — кодом возврата.</summary>
        private async Task ReplyProc(JsonElement msg)
        {
            string id = Str(msg, "id") ?? "";
            string op = Str(msg, "op") ?? "";
            JsonElement a = msg.TryGetProperty("a", out var x) ? x : default;
            if (op == "kill")
            {
                Proc.Kill(Str(msg, "key") ?? id);
                await SendAsync(new { t = "reply", id, ok = true });
                return;
            }
            await Proc.RunAsync(this, id, a);
        }

        /// <summary>Одностороннее сообщение странице (window.RUIN.onMessage).</summary>
        public async Task SendAsync(object payload)
        {
            string json;
            try { json = JsonSerializer.Serialize(payload); }
            catch (Exception ex) { LogFirst("send: сериализация " + ex.Message); return; }
            await Exec("window.RUIN&&window.RUIN.onMessage(" + json + ")");
        }

        /// <summary>Сколько раз достучаться до страницы не вышло — дальше лог не заполняем.</summary>
        private int _execFails;

        /// <summary>
        /// Нить, на которой создан WebView2 (там же, где крутится Application.Run).
        /// Вывод процесса приходит с пула нитей, а CoreWebView2 с чужой нити трогать
        /// нельзя, поэтому все вызовы страницы перекладываем на свою нить сами.
        /// InvokeRequired в этом месте показывал false, так что сравниваем id нити.
        /// </summary>
        private int _uiTid;

        private bool OffUi()
        {
            if (_uiTid == 0) return false;
            return Environment.CurrentManagedThreadId != _uiTid;
        }

        private Task Exec(string script)
        {
            var view = _view;
            if (view == null) { LogFirst("exec: нет view"); return Task.CompletedTask; }
            if (OffUi())
            {
                // CoreWebView2 нельзя трогать с нити пула: обращение к свойству бросает
                // исключение, а вызов вида «_ = SendAsync()» его молча глотает — строки mvn
                // и пропадали. Поэтому на чужой нити только кладём работу в очередь UI-потока.
                try
                {
                    view.BeginInvoke(new Action(() => { try { OnUi(view, script); } catch (Exception ex) { Fail("exec queue", ex); } }));
                }
                catch (Exception ex) { Fail("exec begin", ex); }
                return Task.CompletedTask;
            }
            try { OnUi(view, script); }
            catch (Exception ex) { Fail("exec", ex); }
            return Task.CompletedTask;
        }

        /// <summary>Вызов скрипта страницы с UI-потока; ждём только ради того, чтобы поймать исключение.</summary>
        private void OnUi(WebView2 view, string script)
        {
            var core = view.CoreWebView2;
            if (core == null) { LogFirst("exec: нет core"); return; }
            core.ExecuteScriptAsync(script).ContinueWith(
                (t) => { if (t.IsFaulted) Fail("exec", t.Exception!.GetBaseException()); },
                TaskScheduler.Default);
        }

        private void Fail(string where, Exception ex)
        {
            if (Interlocked.Increment(ref _execFails) <= 8) Log.Write(where + " упал: " + ex.Message);
        }

        public void LogLine(string line) => Log.Write(line);

        /// <summary>Первые несколько повторов одной строки — чтобы отладка моста не превращала лог в простыню.</summary>
        private static readonly Dictionary<string, int> LogSeen = new();

        private static void LogFirst(string line)
        {
            lock (LogSeen)
            {
                string key = line.Length > 24 ? line.Substring(0, 24) : line;
                LogSeen.TryGetValue(key, out int n);
                if (n >= 4) return;
                LogSeen[key] = n + 1;
            }
            Log.Write(line);
        }

        /// <summary>Ссылки (канал, документация) уходят в системный браузер — внутри приложения им делать нечего.</summary>
        private void OpenExternal(string url)
        {
            if (string.IsNullOrWhiteSpace(url)) return;
            var u = new Uri(url, UriKind.RelativeOrAbsolute);
            if (!u.IsAbsoluteUri || !(u.Scheme == "http" || u.Scheme == "https" || u.Scheme == "mailto" || u.Scheme == "tg"))
            {
                Log.Write("ссылка проигнорирована: " + url);
                return;
            }
            try
            {
                Process.Start(new ProcessStartInfo { FileName = url, UseShellExecute = true });
                Log.Write("открыл в браузере: " + url);
            }
            catch (Exception ex)
            {
                Log.Write("не открыл ссылку: " + url + " — " + ex.Message);
            }
        }

        private void OnDownloadStarting(object sender, CoreWebView2DownloadStartingEventArgs e)
        {
            // Запасной путь: если страница всё же скачала через <a download>.
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
            try
            {
                Directory.CreateDirectory(dir);
                var op = e.DownloadOperation;
                // Имя берём из пути, который подставил сам runtime: SuggestedFileName
                // в этой версии SDK отсутствует.
                string name = null;
                try { name = Path.GetFileName(e.ResultFilePath); } catch { name = null; }
                if (string.IsNullOrEmpty(name)) name = Path.GetFileName(op.Uri);
                if (string.IsNullOrEmpty(name) || name.Length > 120 || name.Contains(":")) name = "ruin-de-export.zip";
                string target = Unique(Path.Combine(dir, name));
                e.ResultFilePath = target;
                NotifySaved(target);
            }
            catch { /* пусть runtime сам разберётся */ }
        }

        private static void Step(List<string> steps, string name) { steps.Add(name); }

        private static string Trim(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            return s.Length <= 240 ? s : s.Substring(0, 240) + "…";
        }

        private static string Str(JsonElement obj, string key)
        {
            return obj.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
        }

        private void NotifySaved(string path)
        {
            if (_view?.CoreWebView2 == null) return;
            string json = JsonSerializer.Serialize(new { t = "saved", path });
            _ = Exec("window.RUIN&&window.RUIN.onMessage(" + json + ")");
        }

        /// <summary>Нативный «Сохранить как» и запись байтов.</summary>
        public string SaveTo(IWin32Window owner, string fileName, string mime, string base64)
        {
            if (_savingDialog) return null;
            _savingDialog = true;
            try
            {
                if (string.IsNullOrWhiteSpace(fileName)) fileName = "ruin-de-export";
                fileName = SanitizeName(fileName);
                byte[] data;
                try { data = string.IsNullOrEmpty(base64) ? Array.Empty<byte>() : Convert.FromBase64String(base64); }
                catch { return "#bad-base64"; }

                if (!string.IsNullOrEmpty(AutoSaveDir))
                {
                    Directory.CreateDirectory(AutoSaveDir);
                    var auto = Unique(Path.Combine(AutoSaveDir, fileName));
                    File.WriteAllBytes(auto, data);
                    NotifySaved(auto);
                    return auto;
                }

                using var dlg = new SaveFileDialog
                {
                    Title = "Сохранить экспорт",
                    FileName = fileName,
                    Filter = FilterFor(fileName),
                    AddExtension = true,
                    RestoreDirectory = true,
                    InitialDirectory = LastDir(fileName),
                };
                if (dlg.ShowDialog(owner ?? _form) != DialogResult.OK) return null;

                File.WriteAllBytes(dlg.FileName, data);
                RememberDir(dlg.FileName);
                NotifySaved(dlg.FileName);
                return dlg.FileName;
            }
            finally { _savingDialog = false; }
        }

        private static string LastDir(string fileName)
        {
            string ext = Path.GetExtension(fileName).ToLowerInvariant();
            string mem = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "RuinDE", "last" + ext);
            try { if (File.Exists(mem)) { var d = File.ReadAllText(mem).Trim(); if (Directory.Exists(d)) return d; } } catch { }
            string dl = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
            return Directory.Exists(dl) ? dl : Environment.GetFolderPath(Environment.SpecialFolder.Desktop);
        }

        private static void RememberDir(string file)
        {
            try
            {
                string dir = Path.GetDirectoryName(file);
                string ext = Path.GetExtension(file).ToLowerInvariant();
                string mem = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "RuinDE");
                Directory.CreateDirectory(mem);
                File.WriteAllText(Path.Combine(mem, "last" + ext), dir);
            }
            catch { }
        }

        private static string FilterFor(string fileName)
        {
            string ext = Path.GetExtension(fileName).TrimStart('.').ToLowerInvariant();
            return ext switch
            {
                "java" => "Java-исходник (*.java)|*.java|Все файлы (*.*)|*.*",
                "zip" => "Архив zip (*.zip)|*.zip|Все файлы (*.*)|*.*",
                "txt" => "Текст (*.txt)|*.txt|Все файлы (*.*)|*.*",
                _ => "Все файлы (*.*)|*.*",
            };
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

        /* ------------------------------------------------------------ загрузка jar */

        /// <summary>Выбор папки проекта. Возвращает путь и открывает его для fs-операций.</summary>
        private string PickFolder()
        {
            using var dlg = new FolderBrowserDialog
            {
                Description = "Папка проекта — её содержимое приложение сможет читать и менять",
                ShowNewFolderButton = true,
            };
            string last = RecentProjectDir();
            if (!string.IsNullOrEmpty(last) && Directory.Exists(last)) dlg.SelectedPath = last;
            var r = _form != null ? dlg.ShowDialog(_form) : dlg.ShowDialog();
            if (r != DialogResult.OK) return null;
            Workspace.Grant(dlg.SelectedPath);
            RememberProjectDir(dlg.SelectedPath);
            Log.Write("папка проекта: " + dlg.SelectedPath);
            return NormOrNull(dlg.SelectedPath);
        }

        private static string NormOrNull(string p)
        {
            try { return Path.GetFullPath(p); } catch { return p; }
        }

        private static string ProjectFile => Path.Combine(UserState.Dir, "project.txt");

        public static string RecentProjectDir()
        {
            try { return File.Exists(ProjectFile) ? File.ReadAllText(ProjectFile).Trim() : null; }
            catch { return null; }
        }

        public static void RememberProjectDir(string dir)
        {
            try
            {
                Directory.CreateDirectory(UserState.Dir);
                File.WriteAllText(ProjectFile, dir ?? "");
            }
            catch { }
        }

        public async Task LoadJarAsync(string path)
        {
            Log.Write("аргумент-файл: " + path);
            // Папка jar'а раздаётся fs-мосту: там же обычно лежат соседние релизы и README.
            try { Workspace.Grant(Path.GetDirectoryName(Path.GetFullPath(path))); } catch { }
            byte[] bytes;
            try { bytes = await Task.Run(() => File.ReadAllBytes(path)); }
            catch (Exception ex) { Log.Write("не прочитан: " + ex.Message); return; }
            string b64 = Convert.ToBase64String(bytes);
            if (_form != null) _form.Text = "Ruin DE [ Beta ] · " + Host.Version + " — " + Path.GetFileName(path);
            // loadBytes(имя, base64) — два аргумента, как в самопроверке.
            string script = "window.RUIN&&window.RUIN.loadBytes(" +
                JsonSerializer.Serialize(Path.GetFileName(path)) + "," + JsonSerializer.Serialize(b64) + ")";
            string result = await _view.CoreWebView2.ExecuteScriptAsync(script);
            Log.Write("передан странице: " + bytes.Length + " байт · ответ: " + Trim(result));
            await Task.Delay(1500);
            string info = await _view.CoreWebView2.ExecuteScriptAsync(
                "JSON.stringify({boot: window.__RUIN_BOOT, ru: typeof window.RUIN, " +
                "cw: !!(window.chrome && window.chrome.webview), state: window.RuinApp ? RuinApp.info() : null})");
            Log.Write("состояние страницы: " + Trim(info));
        }

        /* ------------------------------------------------------------------ selftest */

        public int RunSelfTest(Options opt)
        {
            var report = new SelfTest.Report { started = DateTime.Now.ToString("s") };
            var form = new Form
            {
                Text = "Ruin DE selftest",
                StartPosition = FormStartPosition.Manual,
                // В режиме снимков окно выводим на экран: PrintWindow снимает и спрятанное
                // окно, но так честнее — видно, что реально происходит.
                Location = new System.Drawing.Point(string.IsNullOrEmpty(opt.Shots) ? -4000 : 40, string.IsNullOrEmpty(opt.Shots) ? -4000 : 40),
                ClientSize = new System.Drawing.Size(1400, 880),
                ShowInTaskbar = false,
            };
            _form = form;
            _view = new WebView2 { Dock = DockStyle.Fill };
            _uiTid = Environment.CurrentManagedThreadId;
            form.Controls.Add(_view);

            string jar = opt.JarPath ?? FindSampleJar();
            report.jar = jar;
            report.icon = IconLoader.TryLoad(out _);
            if (string.IsNullOrEmpty(opt.DataDir)) opt.DataDir = Path.Combine(Path.GetTempPath(), "RuinDE-selftest-data");
            UserState.Dir = opt.DataDir;
            AutoSaveDir = Path.Combine(Path.GetTempPath(), "RuinDE-selftest-out");
            try { if (Directory.Exists(AutoSaveDir)) Directory.Delete(AutoSaveDir, true); } catch { }
            try { Directory.Delete(opt.DataDir, true); } catch { }
            try { if (Directory.Exists(SelfTestProjDir)) Directory.Delete(SelfTestProjDir, true); } catch { }
            // Путь обновления, а не чистой установки: кладём settings.json как после rev3
            // (тема night, флага миграции нет). rev4 обязан включить obsidian один раз и
            // не тронуть акцент/размеры/курсор — ровно то, что лежит у живого пользователя.
            try
            {
                Directory.CreateDirectory(opt.DataDir);
                File.WriteAllText(Path.Combine(opt.DataDir, "settings.json"),
                    "{\"theme\":\"night\",\"accent\":\"blue\",\"uifs\":14,\"fs\":13,\"density\":\"normal\",\"wrap\":true,\"cursor\":\"sys\",\"gutter\":true}");
            }
            catch { }
            // Самопроверка работает без диалогов, поэтому права на каталоги раздаём напрямую:
            // fs-операции в тестовом режиме должны вести себя как после «выбрать папку».
            foreach (var d in new[] { opt.DataDir, AutoSaveDir, SelfTestProjDir })
            {
                try { Directory.CreateDirectory(d); } catch { }
                Workspace.Grant(d);
            }
            Workspace.Grant(RecentProjectDir());

            form.Shown += async (_, __) =>
            {
                var steps = new List<string>();
                try
                {
                    Step(steps, "html");
                    LayoutHtml();
                    var tmp = Path.Combine(Path.GetTempPath(), "RuinDE-selftest-" + Guid.NewGuid().ToString("N"));
                    Step(steps, "environment");
                    var env = await CoreWebView2Environment.CreateAsync(null, tmp, null);
                    Step(steps, "core");
                    await _view.EnsureCoreWebView2Async(env);
                    var core = _view.CoreWebView2;
                    core.Settings.AreDevToolsEnabled = false;
                    core.Settings.AreDefaultContextMenusEnabled = false;
                    try { core.Settings.AreBrowserAcceleratorKeysEnabled = false; } catch { }
                    report.devtoolsOff = !core.Settings.AreDevToolsEnabled;
                    Step(steps, "bridge");
                    await core.AddScriptToExecuteOnDocumentCreatedAsync(BootScript());
                    core.WebMessageReceived += OnWebMessage;

                    var nav = new TaskCompletionSource<bool>();
                    core.NavigationCompleted += (_, e) => { if (e.IsSuccess) nav.TrySetResult(true); else nav.TrySetException(new Exception("navigate: " + e.WebErrorStatus)); };
                    Step(steps, "navigate");
                    core.Navigate(new Uri(_htmlPath).AbsoluteUri);
                    await nav.Task.WaitAsync(TimeSpan.FromSeconds(20));

                    Step(steps, "load");
                    if (!string.IsNullOrEmpty(jar) && File.Exists(jar)) await LoadJarAsync(jar);

                    Step(steps, "probe");
                    await SelfTest.Probe(core, report, jar);

                    Step(steps, "ui");
                    if (!string.IsNullOrEmpty(opt.Shots)) await SelfTest.Shots(core, _form, opt.Shots, SelfTestProjDir, report);
                    else await SelfTest.Ui(core, report, AutoSaveDir, opt.ProjBuild);

                    // Прогон по ширинам — ПОСЛЕ Ui: она в конце пишет свой список проблем целиком
                    // (report.uiProblems = bad), и всё, добавленное раньше, просто стиралось.
                    // Жалоба тестировщика — «наезд кнопок, даже на весь экран», а Ui мерит одну ширину.
                    Step(steps, "sweep");
                    await SelfTest.Sweep(core, _form, report);

                    // Движение — после свипа: он мерит геометрию на замороженной анимации
                    // (.notrans), а тут как раз нужно посмотреть, что без заморозки всё живое.
                    Step(steps, "motion");
                    await SelfTest.Motion(core, report);

                    Step(steps, "close");
                    report.closed = await SelfTest.Eval(core,
                        "(function(){var ok=RuinApp.close(true);return {ok:ok,entries:RuinApp.info().entries,tree:document.querySelectorAll('#tree .node').length};})()");

                    Step(steps, "reopen");
                    if (!string.IsNullOrEmpty(jar) && File.Exists(jar)) await LoadJarAsync(jar);
                    var after = await SelfTest.Eval(core,
                        "(function(){var i=RuinApp.info();return !!(i.entries>0&&i.classes>0&&i.nodes>0&&!window.RUIN_ERRORS.length);})()");
                    bool uiClean = report.uiProblems == null || report.uiProblems.Count == 0;
                    bool emptyWhenClosed = report.closed is JsonElement ce &&
                        ce.TryGetProperty("entries", out var en) && en.ValueKind == JsonValueKind.Number && en.GetInt32() == 0;
                    report.ok = report.ok && uiClean && SelfTest.IsTrue(after) && emptyWhenClosed && report.devtoolsOff;
                    if (!uiClean) Log.Write("UI-проблемы: " + string.Join("; ", report.uiProblems));
                    Log.Write($"итог selftest: ok={report.ok} uiClean={uiClean} reopen={SelfTest.IsTrue(after)} closedEmpty={emptyWhenClosed} devtoolsOff={report.devtoolsOff}");
                    Step(steps, "done");
                }
                catch (Exception e)
                {
                    report.error = e.GetType().Name + ": " + e.Message;
                    report.trace = string.Join("\n", (e.ToString() ?? "").Split('\n').Take(12));
                }
                finally
                {
                    report.steps = steps;
                    report.finished = DateTime.Now.ToString("s");
                    try
                    {
                        File.WriteAllText(opt.Out, JsonSerializer.Serialize(report, new JsonSerializerOptions { WriteIndented = true }));
                    }
                    catch { }
                    form.Close();
                }
            };

            Application.Run(form);
            Console.WriteLine("selftest: " + opt.Out);
            return report.ok ? 0 : 1;
        }

        /// <summary>Свой релизный jar для самопроверки: поднимаемся вверх от каталога exe.</summary>
        private static string FindSampleJar()
        {
            string[] probes = { "Ruin-Watch", "FeatherPunish", "Ruin-RegenZone" };
            var dirs = new List<string>();
            string cur = AppContext.BaseDirectory;
            for (int i = 0; i < 9 && cur != null; i++)
            {
                dirs.Add(cur);
                cur = Path.GetDirectoryName(cur);
            }
            foreach (var d in dirs)
            {
                foreach (var p in probes)
                {
                    var rel = Path.Combine(d, p, "release");
                    if (!Directory.Exists(rel)) continue;
                    var jar = Directory.GetFiles(rel, "*.jar").OrderBy(f => f.Length).FirstOrDefault();
                    if (jar != null) return jar;
                }
            }
            return null;
        }
    }

    /// <summary>
    /// Файловая часть моста: страница видит диск только через эти операции и только внутри папок,
    /// показанных пользователем в этом сеансе (pickFolder, «открыть с помощью», --selftest).
    /// </summary>
    internal static class Workspace
    {
        private static readonly HashSet<string> Granted = new(StringComparer.OrdinalIgnoreCase);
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
                        if (full.Equals(g, StringComparison.OrdinalIgnoreCase) ||
                            full.StartsWith(g + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) return true;
                }
            }
            catch { }
            return false;
        }

        public static int GrantCount
        {
            get { lock (Gate) return Granted.Count; }
        }

        private static string Norm(string p)
        {
            string s = (p ?? "").Replace('/', Path.DirectorySeparatorChar).Replace('\\', Path.DirectorySeparatorChar);
            return Path.GetFullPath(s).TrimEnd(Path.DirectorySeparatorChar);
        }

        private static string Rel(string root, string full)
        {
            string r = full.Length > root.Length ? full.Substring(root.Length + 1) : "";
            return r.Replace(Path.DirectorySeparatorChar, '/');
        }

        private static string Arg(JsonElement a, string key)
        {
            try { return a.ValueKind == JsonValueKind.Object && a.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null; }
            catch { return null; }
        }

        /// <summary>Единая точка входа: op — имя операции, a — аргументы.</summary>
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
            try { root = Norm(rootDir); }
            catch { return new { ok = false, err = "некорректный путь" }; }
            if (!Directory.Exists(root)) return new { ok = false, err = "нет папки: " + root };
            if (!GrantedAny(root)) return new { ok = false, err = "папка не выбрана в этом сеансе: " + root };

            string rel = Arg(a, "path") ?? "";
            string full;
            try { full = Norm(Path.IsPathRooted(rel) ? rel : Path.Combine(root, rel)); }
            catch { return new { ok = false, err = "некорректный путь" }; }
            if (!full.Equals(root, StringComparison.OrdinalIgnoreCase) &&
                !full.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                return new { ok = false, err = "вне папки проекта" };

            switch (op)
            {
                case "exists":
                    {
                        bool isDir = Directory.Exists(full);
                        bool isFile = !isDir && File.Exists(full);
                        return new { ok = true, exists = isDir || isFile, dir = isDir,
                            size = isFile ? new FileInfo(full).Length : 0L };
                    }
                case "open":
                    {
                        // Отдать наверх абсолютный путь: его оболочка же и подставит в заголовок окна.
                        if (!File.Exists(full)) return new { ok = false, err = "нет файла: " + Rel(root, full) };
                        return new { ok = true, path = full, size = new FileInfo(full).Length };
                    }
                case "list":
                    {
                        if (!Directory.Exists(full)) return new { ok = false, err = "нет папки: " + Rel(root, full) };
                        var items = new List<(string name, string path, bool dir, long size)>();
                        foreach (var d in SafeDirs(full))
                            items.Add((Path.GetFileName(d), Rel(root, d), true, 0));
                        foreach (var f in SafeFiles(full))
                        {
                            long len = 0;
                            try { len = new FileInfo(f).Length; } catch { }
                            items.Add((Path.GetFileName(f), Rel(root, f), false, len));
                        }
                        // Папки первыми: так дерево проекта читается так же, как в проводнике.
                        items.Sort((x, y) =>
                        {
                            if (x.dir != y.dir) return x.dir ? -1 : 1;
                            return string.Compare(x.name, y.name, StringComparison.OrdinalIgnoreCase);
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
                        Directory.CreateDirectory(Path.GetDirectoryName(full));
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
            try { return Directory.GetDirectories(dir).Where(d => !Hidden(d)).OrderBy(d => d, StringComparer.OrdinalIgnoreCase); }
            catch { return Enumerable.Empty<string>(); }
        }

        private static IEnumerable<string> SafeFiles(string dir)
        {
            try { return Directory.GetFiles(dir).Where(f => !Hidden(f)).OrderBy(f => f, StringComparer.OrdinalIgnoreCase); }
            catch { return Enumerable.Empty<string>(); }
        }

        private static bool Hidden(string path)
        {
            try { return (File.GetAttributes(path) & FileAttributes.Hidden) != 0; }
            catch { return false; }
        }

        /// <summary>mvn.cmd и java.exe ищутся в PATH руками: Process.Start без shell не умеет расширения.</summary>
        public static string FindExecutable(string name)
        {
            if (string.IsNullOrWhiteSpace(name)) return null;
            try
            {
                if (Path.IsPathRooted(name) && File.Exists(name)) return Norm(name);
                string path = Environment.GetEnvironmentVariable("PATH") ?? "";
                string ext = Environment.GetEnvironmentVariable("PATHEXT") ?? ".COM;.EXE;.BAT;.CMD";
                var hasExt = Path.HasExtension(name);
                foreach (var raw in path.Split(';'))
                {
                    string d = raw.Trim().Trim('"');
                    if (d.Length == 0) continue;
                    try
                    {
                        if (!Directory.Exists(d)) continue;
                        if (hasExt)
                        {
                            string one = Path.Combine(d, name);
                            if (File.Exists(one)) return Norm(one);
                            continue;
                        }
                        foreach (var e in ext.Split(';'))
                        {
                            if (e.Length == 0) continue;
                            string one = Path.Combine(d, name + e.Trim());
                            if (File.Exists(one)) return Norm(one);
                        }
                    }
                    catch { }
                }
            }
            catch { }
            return null;
        }

        private static object Field(object o, string key)
        {
            try
            {
                using var d = JsonDocument.Parse(JsonSerializer.Serialize(o));
                if (d.RootElement.TryGetProperty(key, out var v)) return Workspace.Clone(v);
            }
            catch { }
            return null;
        }

        private static object Clone(JsonElement e)
        {
            if (e.ValueKind == JsonValueKind.True) return true;
            if (e.ValueKind == JsonValueKind.False) return false;
            if (e.ValueKind == JsonValueKind.Number) return e.GetRawText();
            if (e.ValueKind == JsonValueKind.String) return e.GetString();
            return e.GetRawText();
        }
    }

    /// <summary>
    /// Запуск сборочных команд. Разрешён небольшой список утилит — не «что угодно», потому что
    /// страница живёт в том же процессе и лишний вектор атаки нам не нужен.
    /// </summary>
    internal static class Proc
    {
        private static readonly Dictionary<string, Process> Running = new();
        private static readonly object Gate = new();

        private static readonly string[] Allowed =
        {
            "mvn", "mvn.cmd", "mvn.bat", "java", "java.exe", "jar", "jar.exe", "javap", "javap.exe", "git", "git.exe",
        };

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
                if (!IsAllowed(file))
                {
                    await shell.SendAsync(new { t = "reply", id, ok = false, err = "команда не в списке разрешённых: " + file });
                    return;
                }
                if (!Workspace.GrantedAny(root))
                {
                    await shell.SendAsync(new { t = "reply", id, ok = false, err = "папка не выбрана в этом сеансе" });
                    return;
                }
                string exe = Workspace.FindExecutable(file);
                if (exe == null)
                {
                    await shell.SendAsync(new { t = "reply", id, ok = false, err = "не найден в PATH: " + file });
                    return;
                }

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
                    CreateNoWindow = true,
                    StandardOutputEncoding = Encoding.UTF8,
                    StandardErrorEncoding = Encoding.UTF8,
                };
                foreach (var s in args) psi.ArgumentList.Add(s);

                var p = new Process { StartInfo = psi, EnableRaisingEvents = true };
                int seen = 0;
                p.OutputDataReceived += (_, e) => { if (e.Data != null) { Interlocked.Increment(ref seen); _ = shell.SendAsync(new { t = "proc", id, stream = "out", data = e.Data }); } };
                p.ErrorDataReceived += (_, e) => { if (e.Data != null) { Interlocked.Increment(ref seen); _ = shell.SendAsync(new { t = "proc", id, stream = "err", data = e.Data }); } };
                if (!p.Start())
                {
                    await shell.SendAsync(new { t = "reply", id, ok = false, err = "не удалось запустить " + exe });
                    return;
                }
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
                // Drain на пуле потоков: UI-потоку в это время есть чем ответить на последние Invoke из вывода.
                await Task.Run(() => { try { p.WaitForExit(); } catch { } });
                int code = 0;
                try { code = p.ExitCode; } catch { }
                lock (Gate) Running.Remove(key);
                Log.Write("proc итог: " + Path.GetFileName(exe) + " код " + code + " · строк вывода " + seen);
                await shell.SendAsync(new { t = "reply", id, ok = code == 0, code, stream = "done" });
            }
            catch (Exception ex)
            {
                Log.Write("proc упал: " + ex.Message);
                await shell.SendAsync(new { t = "reply", id, ok = false, err = ex.Message });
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
                    CreateNoWindow = true,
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

    /* ------------------------------------------------------------------ мост JS */

    internal static class Bridge
    {
        /// <summary>
        /// Инжектится в каждый документ до DOMContentLoaded. Даёт странице window.RUIN:
        /// save() — байты уходят в C# и там открывается «Сохранить как», loadBytes() —
        /// обратная сторона для «Открыть с помощью».
        /// </summary>
        public const string BootJs = @"(function () {
  try { window.__RUIN_BOOT = 1; } catch (e) {}
  var host = window.chrome && window.chrome.webview;
  if (!host) { try { window.__RUIN_BOOT = 'no-host'; } catch (e) {} return; }
  function toB64(u8) {
    var CH = 0x8000, parts = [];
    for (var i = 0; i < u8.length; i += CH) {
      parts.push(String.fromCharCode.apply(null, u8.subarray(i, Math.min(u8.length, i + CH))));
    }
    return btoa(parts.join(''));
  }
  function bytes(data) {
    if (data instanceof Blob) return data.arrayBuffer().then(function (b) { return new Uint8Array(b); });
    if (data instanceof ArrayBuffer) return Promise.resolve(new Uint8Array(data));
    if (data instanceof Uint8Array) return Promise.resolve(data);
    return Promise.resolve(new TextEncoder().encode(String(data)));
  }
  // Один канал на всё: каждый запрос получает id, ответ shell кладёт обратно на этот id.
  var pending = {}, seq = 0, watchers = [];
  function ask(t, payload, onLine, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var id = 'q' + (++seq);
      payload.t = t; payload.id = id;
      // onId нужен вызывающему до того, как уйдёт postMessage: иначе «стоп» не успеет узнать id.
      var cb = payload.onId;
      delete payload.onId;
      pending[id] = { resolve: resolve, reject: reject, onLine: onLine };
      if (cb) { try { cb(id); } catch (e) {} }
      try { host.postMessage(payload); }
      catch (e) { delete pending[id]; reject(e); return; }
      if (timeoutMs) setTimeout(function () {
        if (!pending[id]) return;
        delete pending[id];
        reject(new Error('оболочка не ответила на ' + t));
      }, timeoutMs);
    });
  }
  var api = {
    isHost: true,
    save: function (name, data, mime) {
      return bytes(data).then(function (u8) {
        host.postMessage({ t: 'save', n: name, m: mime || '', b: toB64(u8) });
        return true;
      });
    },
    log: function (m) { try { host.postMessage({ t: 'log', m: String(m) }); } catch (e) {} },
    state: function (json) { try { host.postMessage({ t: 'state', j: String(json) }); } catch (e) {} },
    // Буфер обмена: в WebView2 браузерный API работает только у окна в фокусе, поэтому
    // страница может попросить положить строку нативную часть. Ответа не ждём — см. ClipText.
    clip: function (text) { try { host.postMessage({ t: 'clip', s: String(text) }); return true; } catch (e) { return false; } },
    // Файлы: только внутри папок, которые пользователь выбрал в этом сеансе.
    fs: function (op, args, timeoutMs) { return ask('fs', { op: op, a: args || {} }, null, timeoutMs === 0 ? 0 : (timeoutMs || 30000)); },
    pickFolder: function () { return ask('fs', { op: 'pickFolder', a: {} }, null, 0); },
    toolchain: function () { return ask('fs', { op: 'toolchain', a: {} }, null, 60000); },
    // Процесс: onLine ловит вывод построчно, промис выполняется кодом возврата.
    proc: function (opt, onLine) {
      return ask('proc', {
        onId: opt.onId,
        a: { file: opt.file, args: opt.args || [], root: opt.root || '', timeoutMs: opt.timeoutMs || 0 }
      }, onLine, opt.waitMs || 0);
    },
    kill: function (key) { return ask('proc', { op: 'kill', key: String(key) }, null, 10000); },
    // Обновления: итог операции — промис, прогресс загрузки приходит отдельными t='upd'
    // и уходит в watchers (RUIN.on). Для download таймаут ставят 0: файл может идти минуты.
    update: function (op, args, timeoutMs) {
      var a = args || {};
      return ask('upd', { op: op, repo: String(a.repo || '') }, null, timeoutMs === 0 ? 0 : (timeoutMs || 45000));
    },
    on: function (fn) {
      watchers.push(fn);
      return function () { var i = watchers.indexOf(fn); if (i >= 0) watchers.splice(i, 1); };
    },
    onMessage: function (msg) {
      if (!msg) return;
      try {
        // Счётчики пришедших сообщений: по ним видно, что поток вывода доехал до страницы.
        window.__RCV = (window.__RCV || 0) + 1;
        if (msg.t === 'proc') window.__RSTR = (window.__RSTR || 0) + 1;
      } catch (e) {}
      if (msg.t === 'reply' && msg.id && pending[msg.id]) {
        var p = pending[msg.id];
        delete pending[msg.id];
        p.resolve(msg);
        return;
      }
      if (msg.t === 'proc' && msg.id && pending[msg.id] && pending[msg.id].onLine) {
        try { pending[msg.id].onLine(msg); } catch (e) {}
        return;
      }
      if (msg.t === 'saved' && window.RUIN_ON_SAVE) window.RUIN_ON_SAVE(msg.path);
      for (var i = 0; i < watchers.length; i++) { try { watchers[i](msg); } catch (e) {} }
    },
    loadBytes: function (name, b64) {
      var bin = atob(b64), u8 = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      if (window.RuinApp) window.RuinApp.loadBytes(name, u8);
    }
  };
  try { Object.defineProperty(window, 'RUIN', { value: api, enumerable: false }); } catch (e) { window.RUIN = api; }
})();
";
    }

    /// <summary>
    /// Буфер обмена окна. Нужен вкладке «Градиент»: WebView2 отдаёт navigator.clipboard и
    /// execCommand('copy') только сфокусированному окну, а кнопка обязана работать и в скрытом
    /// прогоне selftest. Text/Err — след последней записи: по нему самопроверка судит честно,
    /// а не по надежде, что асинхронный postMessage дошёл.
    /// </summary>
    internal static class Clip
    {
        public static string Text = "";
        public static string Err = "";

        public static void Put(string s)
        {
            Text = s ?? "";
            Err = "";
            for (int n = 1; n <= 3; n++)
            {
                try
                {
                    if (Text.Length == 0) Clipboard.Clear();
                    else Clipboard.SetText(Text);
                    return;
                }
                catch (Exception ex)
                {
                    // CLIPBRD_E_CANT_OPEN: чужой процесс держит буфер. Пауза короткая, их три.
                    Err = ex.GetType().Name + ": " + ex.Message;
                    Thread.Sleep(40);
                }
            }
        }
    }

    /// <summary>
    /// Одна строка в log.txt внутри папки данных (по умолчанию %LOCALAPPDATA%\RuinDE) —
    /// чтобы понимать, что увидел exe при запуске. Пишем в UserState.Dir, а не в жёсткий
    /// путь: иначе тестовые прогоны с --data засоряли бы настоящую папку программы.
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

    /// <summary>Версия и заголовок: берутся из атрибутов сборки, чтобы не расходиться с csproj.</summary>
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

    /// <summary>Настройки страницы: %LOCALAPPDATA%\RuinDE\settings.json — одна JSON-строка целиком.</summary>
    internal static class UserState
    {
        public static string Dir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "RuinDE");

        private static string FilePath => Path.Combine(Dir, "settings.json");

        public static string Load()
        {
            try { return File.Exists(FilePath) ? File.ReadAllText(FilePath) : null; }
            catch { return null; }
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

    /// <summary>Размер и положение окна переживают перезапуск.</summary>
    internal static class WindowMemory
    {
        private static string FilePath => Path.Combine(UserState.Dir, "window.txt");

        public static void Restore(Form form)
        {
            try
            {
                if (!File.Exists(FilePath)) return;
                var p = File.ReadAllText(FilePath).Split(',');
                if (p.Length < 5) return;
                var bounds = new System.Drawing.Rectangle(int.Parse(p[0]), int.Parse(p[1]), int.Parse(p[2]), int.Parse(p[3]));
                if (bounds.Width < 400 || bounds.Height < 300) return;
                if (!Screen.AllScreens.Any(s => s.Bounds.IntersectsWith(bounds))) return;
                form.StartPosition = FormStartPosition.Manual;
                form.Bounds = bounds;
                form.WindowState = p[4].Trim() == "max" ? FormWindowState.Maximized : FormWindowState.Normal;
            }
            catch { }
        }

        public static void Remember(Form form)
        {
            try
            {
                Directory.CreateDirectory(UserState.Dir);
                var b = form.WindowState == FormWindowState.Normal ? form.Bounds : form.RestoreBounds;
                File.WriteAllText(FilePath,
                    b.Left + "," + b.Top + "," + b.Width + "," + b.Height + "," + (form.WindowState == FormWindowState.Maximized ? "max" : "normal"));
            }
            catch { }
        }
    }

    internal static class Embedded
    {
        private static string _html;

        public static string Html
        {
            get
            {
                if (_html != null) return _html;
                var asm = Assembly.GetExecutingAssembly();
                foreach (var res in asm.GetManifestResourceNames())
                {
                    if (!res.EndsWith("ruinde.web.html", StringComparison.OrdinalIgnoreCase)) continue;
                    using var s = asm.GetManifestResourceStream(res);
                    using var r = new StreamReader(s, Encoding.UTF8);
                    _html = r.ReadToEnd();
                }
                if (string.IsNullOrEmpty(_html))
                {
                    throw new InvalidOperationException(
                        "В exe не найден встроенный HTML. Соберите страницу (node build.js) до dotnet publish.");
                }
                return _html;
            }
        }
    }

    internal static class IconLoader
    {
        public static bool TryLoad(out System.Drawing.Icon icon)
        {
            icon = null;
            try
            {
                var asm = Assembly.GetExecutingAssembly();
                foreach (var res in asm.GetManifestResourceNames())
                {
                    if (!res.EndsWith("ruinde.ico", StringComparison.OrdinalIgnoreCase)) continue;
                    using var s = asm.GetManifestResourceStream(res);
                    icon = new System.Drawing.Icon(s);
                    return true;
                }
            }
            catch { }
            return false;
        }
    }

    internal static class SelfTest
    {
        public sealed class Report
        {
            public string started { get; set; }
            public List<string> steps { get; set; }
            public string trace { get; set; }
            public string finished { get; set; }
            public string jar { get; set; }
            public bool icon { get; set; }
            public bool devtoolsOff { get; set; }
            public string error { get; set; }
            public bool ok { get; set; }
            public object page { get; set; }
            public object opened { get; set; }
            public object selected { get; set; }
            public object tabs { get; set; }
            public object exports { get; set; }
            public object consoleErrors { get; set; }
            public object env { get; set; }
            public object themes { get; set; }
            public object defaultTheme { get; set; }
            public object stateMigrated { get; set; }
            public object themeAttr { get; set; }
            public object grad { get; set; }
            public object gradPage { get; set; }
            public object gradCopy { get; set; }
            public object gradClip { get; set; }
            public object gradClipHost { get; set; }
            public object gradDom { get; set; }
            public object gradFirst { get; set; }
            public object gradBad { get; set; }
            public object gradLeft { get; set; }
            public object gradAdd { get; set; }
            public object gradDel { get; set; }
            public object gradMm { get; set; }
            public object gradMmEsc { get; set; }
            public object gradMmRaw { get; set; }
            public object gradMmUi { get; set; }
            public object gradMmCopy { get; set; }
            public object gradMmClip { get; set; }
            public object gradMmClipHost { get; set; }
            public object homeBtn { get; set; }
            public object layoutRows { get; set; }
            public object layoutGrad { get; set; }
            public object layoutSweep { get; set; }
            public object classJar { get; set; }
            public object cursor { get; set; }
            public object settings { get; set; }
            public object edit { get; set; }
            public object caretEdit { get; set; }
            public object edited { get; set; }
            public object diff { get; set; }
            public object resourcePatch { get; set; }
            public object jarBuild { get; set; }
            public double jarEntries { get; set; }
            public object home { get; set; }
            public object leftHome { get; set; }
            public object noDevtoolsWord { get; set; }
            public object ide { get; set; }
            public object ideLayout { get; set; }
            public object ideSide { get; set; }
            public object ideDock { get; set; }
            public object ideSplit { get; set; }
            public object ideSplitGeo { get; set; }
            public object ideBottom { get; set; }
            public object ideFolded { get; set; }
            public object ideTabs { get; set; }
            public object jarMarker { get; set; }
            public object projUi { get; set; }
            public object project { get; set; }
            public object projFiles { get; set; }
            public object projBuild { get; set; }
            public object projRun { get; set; }
            public List<string> shots { get; set; } = new();
            public bool hasWizJar { get; set; }
            public string caretAfterOpen { get; set; }
            public string caretAfterGoto { get; set; }
            public object projErr { get; set; }
            public object projGoto { get; set; }
            public object layout { get; set; }
            public object motion { get; set; }
            public object motionLive { get; set; }
            public string motionSkipped { get; set; }
            public object updateUi { get; set; }
            public object updateLive { get; set; }
            public object closed { get; set; }
            public object stateFile { get; set; }
            public List<string> uiProblems { get; set; }
        }

        /// <summary>Смотрит, что получилось после LoadJarAsync: вкладки, экспорт, ошибки страницы.</summary>
        public static async Task Probe(CoreWebView2 core, Report report, string jar)
        {
            report.page = await Eval(core, "({ver: (window.RuinDE||{}).version, host: !!window.RUIN, title: document.title, ready: document.readyState})");
            report.opened = await Eval(core, "window.RuinApp ? RuinApp.info() : null");

            if (!string.IsNullOrEmpty(jar) && File.Exists(jar))
            {
                report.selected = await Eval(core, "window.RuinApp ? RuinApp.openFirstClass() : null");

                var tabs = new Dictionary<string, object>();
                foreach (var tab in new[] { "src", "dis", "info", "str", "dep" })
                {
                    tabs[tab] = await Eval(core, "window.RuinApp ? RuinApp.tab('" + tab + "') : null");
                }
                report.tabs = tabs;

                var exports = new Dictionary<string, object>();
                exports["java"] = await Eval(core, "window.RuinApp ? RuinApp.exportOne() : null");
                await Task.Delay(600);
                exports["zip"] = await Eval(core, "window.RuinApp ? RuinApp.exportAll() : null");
                await Task.Delay(2500);
                exports["saved"] = await Eval(core, "window.RUIN_SAVED||null");
                report.exports = exports;

                report.consoleErrors = await Eval(core, "(window.RUIN_ERRORS||[]).slice(0,20)");
            }

            var verdict = await Eval(core,
                "(function(){var i=window.RuinApp&&RuinApp.info();return !!(i&&i.entries>0&&i.classes>0&&i.nodes>0&&!window.RUIN_ERRORS.length);})()");
            report.ok = report.error == null && IsTrue(verdict);
        }

        public static bool IsTrue(object o) => o is JsonElement je && je.ValueKind == JsonValueKind.True;

        private static string Snip(object o)
        {
            try
            {
                string s = JsonSerializer.Serialize(o);
                return s == null ? "" : (s.Length > 220 ? s.Substring(0, 220) + "…" : s);
            }
            catch { return "?"; }
        }

        /// <summary>Новое в 1.2.0 rev Alpha (ядро 0.1.1): темы, курсор, окно настроек, правка, сборка jar,
        /// закрытие архива, раскладка страницы как в IDE (док с режимами, split с байткодом, эксплорер слева),
        /// канал обновлений с подменой exe и вкладка «Градиент» — от двух до восьми опорных цветов, формат
        /// MiniMessage (rev7, rev8, rev9), плавные переходы и замеры дока на реальном экране (rev10).</summary>
        public static async Task Ui(CoreWebView2 core, Report report, string outDir, bool projBuild = false)
        {
            var bad = new List<string>();
            report.env = await Eval(core, "window.RUIN_ENV||null");
            if (string.IsNullOrEmpty(Str(report.env, "app"))) bad.Add("нет window.RUIN_ENV");

            var themes = new Dictionary<string, object>();
            // rev4: obsidian — тема по умолчанию, даже если в настройках лежала старая (миграция один раз).
            report.defaultTheme = await Eval(core, "({theme:RuinApp.info().theme})");
            if (Str(report.defaultTheme, "theme") != "obsidian") bad.Add("тема по умолчанию не obsidian: " + Snip(report.defaultTheme));
            // Та же миграция должна пережить перезапуск: проверяем, что она записала файл
            // поверх лежавшего там rev3 и не съела его настройки.
            report.stateMigrated = await Task.Run(() =>
            {
                string raw = UserState.Load() ?? "";
                string theme = "", accent = "", fs = "", migrated = "no";
                try
                {
                    using var d = JsonDocument.Parse(raw);
                    var r = d.RootElement;
                    string Get(string k) => r.TryGetProperty(k, out var v) ? v.ToString() : "";
                    theme = Get("theme"); accent = Get("accent"); fs = Get("fs");
                    migrated = r.TryGetProperty("migratedRev4", out var m) && m.ValueKind == JsonValueKind.True ? "yes" : "no";
                }
                catch { }
                // Str() умеет только JsonElement, поэтому сводим к JSON и обратно.
                var anon = new { chars = raw.Length, theme, accent, fs, migrated };
                return (object)JsonDocument.Parse(JsonSerializer.Serialize(anon)).RootElement.Clone();
            });
            if (Str(report.stateMigrated, "migrated") != "yes" || Str(report.stateMigrated, "theme") != "obsidian")
                bad.Add("миграция rev4 не записала obsidian в settings.json: " + Snip(report.stateMigrated));
            if (Str(report.stateMigrated, "accent") != "blue" || Str(report.stateMigrated, "fs") != "13")
                bad.Add("миграция rev4 потеряла старые настройки: " + Snip(report.stateMigrated));
            var ids = await Eval(core, "RuinApp.themeIds()");
            if (ids is JsonElement je && je.ValueKind == JsonValueKind.Array)
            {
                foreach (var id in je.EnumerateArray())
                {
                    string t = id.GetString();
                    if (string.IsNullOrEmpty(t)) continue;
                    themes[t] = await Eval(core, "RuinApp.setTheme('" + t + "')");
                }
            }
            report.themes = themes;
            var bgs = new HashSet<string>();
            foreach (var kv in themes) if (Str(kv.Value, "bg") != null) bgs.Add(Str(kv.Value, "bg"));
            if (themes.Count < 6 || bgs.Count < 6) bad.Add($"тем: {themes.Count}, различных фонов: {bgs.Count}");
            report.themeAttr = await Eval(core, "document.documentElement.getAttribute('data-theme')");

            report.cursor = await Eval(core, "RuinApp.setCursor('ring',150,'#ffffff')");
            if (!(Num(report.cursor, "varlen") > 60 && Str(report.cursor, "cls") == "ccur")) bad.Add("курсор не применился");
            await Eval(core, "RuinApp.setCursor('sys')");

            report.settings = await Eval(core, "RuinApp.settingsOpen()");
            if (!(Num(report.settings, "pages") >= 5 && Num(report.settings, "rows") >= 4 && Truthy(report.settings, "open")))
            {
                bad.Add("окно настроек пустое");
            }
            await Eval(core, "RuinApp.settingsClose()");

            await Eval(core, "RuinApp.tab('src')");
            report.edit = await Eval(core, "RuinApp.editMode(true)");
            if (!Truthy(report.edit, "textarea")) bad.Add("редактор не открылся");
            report.caretEdit = await Eval(core, "RuinApp.ui()");
            if ((Str(report.caretEdit, "caret") ?? "").IndexOf("Стр", StringComparison.Ordinal) < 0)
            {
                bad.Add("в редакторе статус-бар не показывает строку и колонку: " + Str(report.caretEdit, "caret"));
            }
            report.edited = await Eval(core, "RuinApp.applyEdit(function(t){return t+'\\n// RUIN-SELFTEST\\n';})");
            if (!Truthy(report.edited, "edited")) bad.Add("правка не записана");
            report.diff = await Eval(core, "RuinApp.diffInfo()");
            if (Num(report.diff, "adds") < 1) bad.Add("дифф пустой");
            await Eval(core, "RuinApp.editMode(false)");

            // Патчим первый попавшийся текстовый ресурс: у одиночного .class ресурсов нет — тогда пропускаем.
            foreach (var ext in new[] { ".yml", ".properties", ".txt", ".json", ".xml" })
            {
                report.resourcePatch = await Eval(core, "RuinApp.editResource('" + ext + "',function(t){return t+'# RUIN-SELFTEST\\n';})");
                if (Str(report.resourcePatch, "name") != null) break;
            }
            bool patchedResource = Str(report.resourcePatch, "name") != null;
            report.jarBuild = await Eval(core, "RuinApp.jarBuild()");
            await Task.Delay(1400);
            report.jarMarker = JarMarker(outDir, patchedResource);
            if (patchedResource && !Truthy(report.jarMarker, "hasMarker")) bad.Add("патч не попал в собранный jar");
            // rev9: правка класса в редакторе — это текст исходника. В .class её писать
            // нельзя, иначе собранный jar перестаёт читаться декомпиляторами.
            report.classJar = ClassIntegrity(outDir);
            if (Num(report.jarBuild, "classEdits") < 1)
                bad.Add("сборка не посчитала правку класса как неотобранную: " + Snip(report.jarBuild));
            if (!Truthy(report.classJar, "ok")) bad.Add("в собранном jar битые .class: " + Snip(report.classJar));

            int chars = await Task.Run(() => (UserState.Load() ?? "").Length);
            report.stateFile = new { chars, dir = UserState.Dir };
            if (chars == 0) bad.Add("settings.json не записан");

            report.uiProblems = bad;
            report.jarEntries = Num(report.jarBuild, "entries");
            if (report.edited is JsonElement ee &&
                ee.TryGetProperty("lines", out var ln) && ln.ValueKind == JsonValueKind.Number && ln.GetInt32() <= 0)
            {
                bad.Add("правка есть, а строк 0");
            }

            // Главный экран: он вместо пустой декомпиляции, со сферами, кнопками и ссылкой на канал.
            await Eval(core, "RuinApp.goHome(true)");
            report.home = await Eval(core, "RuinApp.homeInfo()");
            if (!(Truthy(report.home, "hero") && Str(report.home, "cls") == "home-mode" &&
                  Num(report.home, "orbs") >= 3 && Num(report.home, "actions") >= 2 && Num(report.home, "keys") >= 6))
            {
                bad.Add("главный экран пустой: " + Snip(report.home));
            }
            if (Str(report.home, "tg") != "https://t.me/RuinStudio") bad.Add("нет ссылки на t.me/RuinStudio");
            if (Str(report.home, "author") != "@feather_off") bad.Add("не указан автор");
            await Eval(core, "RuinApp.goHome(false)");
            report.leftHome = await Eval(core, "RuinApp.homeInfo()");
            if (Truthy(report.leftHome, "home")) bad.Add("кнопка «Домой» не отпускает главный экран");

            // Слово «DevTools» не должно встречаться ни в каком экране.
            await Eval(core, "RuinApp.settingsOpen('О программе')");
            report.noDevtoolsWord = await Eval(core, "document.body.textContent.indexOf('DevTools') < 0");
            await Eval(core, "RuinApp.settingsClose()");
            if (!IsTrue(report.noDevtoolsWord)) bad.Add("в интерфейсе остался текст про DevTools");

            // --- оболочка «Проект»: мастер, файлы на диске и Maven идут через тот же мост, что и кнопки.
            string projDir = Shell.SelfTestProjDir;
            report.projUi = await Eval(core, "(function(){RuinApp.project('open');return RuinApp.project();})()");
            if (Str(report.projUi, "shell") != "proj") bad.Add("не переключился в оболочку проекта: " + Snip(report.projUi));
            if (!Truthy(report.projUi, "bridge")) bad.Add("страница не видит мост fs/proc");
            if (Num(report.projUi, "switches") != 3) bad.Add("переключатель оболочки — не три кнопки: " + Snip(report.projUi));
            if (Num(report.projUi, "dockW") < 200 || Num(report.projUi, "dockH") < 60) bad.Add("панель сборки не отрисовалась: " + Snip(report.projUi));
            if (Num(report.projUi, "logChars") < 5) bad.Add("консоль сборки пустая: " + Snip(report.projUi));

            await Eval(core, "RuinApp.projectSelfTest({dir:" + JsonSerializer.Serialize(projDir) +
                ",build:" + (projBuild ? "true" : "false") + ",ms:600000})");
            object pj = null;
            // Без Maven-прогона раздел заканчивается за секунды; с прогоном ждём столько, сколько стоит сборка.
            for (int i = 0; i < (projBuild ? 2400 : 120); i++)
            {
                await Task.Delay(250);
                pj = await Eval(core, "window.__PJT||null");
                if (Truthy(pj, "done")) break;
            }
            report.project = pj;
            if (pj == null) bad.Add("самопроверка раздела «Проект» не ответила");
            else
            {
                if (Str(pj, "err") != null && Str(pj, "err") != "") bad.Add("раздел «Проект» упал на «" + Str(pj, "stage") + "»: " + Str(pj, "err"));
                if (Num(pj, "listed") < 0) bad.Add("fs list не работает: " + Snip(pj));
                if (Str(pj, "roundtrip") != "ok") bad.Add("запись и чтение разошлись: " + Snip(pj));
                if (Num(pj, "planFiles") < 9) bad.Add("мастер даёт меньше девяти файлов: " + Snip(pj));
                if (!Truthy(pj, "clean")) bad.Add("в шаблоне остались неподставленные токены: " + Snip(pj));
                if (Num(pj, "written") < Num(pj, "planFiles")) bad.Add("часть файлов мастера не записана: " + Snip(pj));
                // Поток вывода должен доходить до страницы: пустая строка в probe значит, что
                // строки mvn потерялись на переходе «нить пула → UI-поток» (см. Exec).
                if (pj is JsonElement pje && pje.TryGetProperty("probe", out var pb)
                    && pb.ValueKind == JsonValueKind.Object && Num(pb, "chars") <= 0)
                {
                    bad.Add("вывод mvn не дошёл до страницы: " + Snip(pj));
                }
                report.projFiles = await Task.Run(() =>
                {
                    string p = Path.Combine(projDir, "proj");
                    return (object)new
                    {
                        pom = File.Exists(Path.Combine(p, "pom.xml")),
                        pluginYml = File.Exists(Path.Combine(p, "src", "main", "resources", "plugin.yml")),
                        javaTree = Directory.Exists(Path.Combine(p, "src", "main", "java")),
                        gitignore = File.Exists(Path.Combine(p, ".gitignore")),
                    };
                });
                foreach (var kv in new[] { "pom", "pluginYml", "javaTree", "gitignore" })
                {
                    if (!Truthy(report.projFiles, kv)) bad.Add("мастер не записал на диск: " + kv + " · " + Snip(report.projFiles));
                }
                if (projBuild)
                {
                    report.projBuild = pj is JsonElement pe && pe.TryGetProperty("build", out var bb) ? Clone(bb) : null;
                    if (report.projBuild == null) bad.Add("maven-прогон не записал результат: " + Snip(pj));
                    else
                    {
                        string st = Str(report.projBuild, "status");
                        if (st != "ok" && st != "fail") bad.Add("parseBuild не понял вывод maven: " + Snip(report.projBuild));
                        if (st == "ok" && !Truthy(report.projBuild, "hasJar")) bad.Add("BUILD SUCCESS, но jar не найден: " + Snip(report.projBuild));
                    }
                }
            }
            // Тот же путь, но через функции кнопок: мастер, дерево, редактор, запись и mvn.
            string uiDir = Path.Combine(projDir, "ui");
            try { if (Directory.Exists(uiDir)) Directory.Delete(uiDir, true); } catch { }
            // Мастер пишет в уже выбранную папку: как после «Обзор» в диалоге, только без диалога.
            try { Directory.CreateDirectory(uiDir); } catch { }
            await Eval(core, "RuinApp.projectUiSelfTest({dir:" + JsonSerializer.Serialize(uiDir) +
                ",build:" + (projBuild ? "true" : "false") + "})");
            object ui = null;
            for (int i = 0; i < (projBuild ? 2400 : 200); i++)
            {
                await Task.Delay(250);
                ui = await Eval(core, "window.__PJUI||null");
                if (Truthy(ui, "done")) break;
            }
            report.projRun = ui;
            string uerr = Str(ui, "err");
            if (ui == null) bad.Add("проверка кнопок «Проект» не ответила");
            else if (!string.IsNullOrEmpty(uerr)) bad.Add("кнопки «Проект» упали на «" + Str(ui, "stage") + "»: " + uerr);
            else
            {
                if (Num(ui, "files") < 5) bad.Add("дерево проекта показало меньше пяти файлов: " + Snip(ui));
                if (!Truthy(ui, "editor")) bad.Add("редактор файла не показался: " + Snip(ui));
                if (!Truthy(ui, "saved")) bad.Add("правка не записалась: " + Snip(ui));
                string pomText = await Task.Run(() =>
                {
                    try { return File.ReadAllText(Path.Combine(uiDir, "pom.xml")); } catch { return ""; }
                });
                if (!pomText.Contains("ruin-ui-selftest")) bad.Add("правка из редактора не легла на диск");
                if (projBuild)
                {
                    if (Str(ui, "status") != "ok") bad.Add("сборка кнопкой не удалась: " + Snip(ui));
                    if (Num(ui, "lines") <= 10) bad.Add("вывод mvn не долился в консоль-панель: " + Snip(ui));
                    string jar = Str(ui, "jar");
                    if (string.IsNullOrEmpty(jar) || !File.Exists(jar.Replace('/', Path.DirectorySeparatorChar)))
                        bad.Add("jar после сборки кнопкой не найден: " + jar);
                }
            }
            await Eval(core, "RuinApp.project('de')");
            if (Str(await Eval(core, "RuinApp.info()"), "shell") != "de") bad.Add("обратно в декомпилятор не вернулось");

            // Страница декомпиляции: плавающий док с режимами, редактор карточкой,
            // эксплорер у левого края, редактор карточкой, pills файлов внизу карточки, статус-бар снизу.
            await Eval(core, "RuinApp.tab('src')");
            report.ide = await Eval(core, "RuinApp.ui()");
            if (Num(report.ide, "rail") < 5) bad.Add("в доке нет круглых кнопок (домой/правка/тема/настройки/закрыть): " + Snip(report.ide));
            if (Num(report.ide, "dockBtns") < 5) bad.Add("в доке нет кнопок действий: " + Snip(report.ide));
            if (Num(report.ide, "modes") != 3) bad.Add("переключатель режима должен быть из трёх кнопок: " + Snip(report.ide));
            if (Str(report.ide, "mode") != "src") bad.Add("обычно показывают только исходник: " + Snip(report.ide));
            if (Str(report.ide, "modeOn") != "vmSource") bad.Add("кнопка «Исходник» не подсвечена: " + Snip(report.ide));
            if (Num(report.ide, "fileTabs") < 1) bad.Add("нет pills открытых файлов");
            if (string.IsNullOrEmpty(Str(report.ide, "path"))) bad.Add("в крошках нет пути к файлу");
            if ((Str(report.ide, "path") ?? "").IndexOf(Str(report.selected, "name") ?? "", StringComparison.Ordinal) < 0)
                bad.Add("в крошках не путь открытого файла: " + Str(report.ide, "path"));
            if (string.IsNullOrEmpty(Str(report.ide, "crumb"))) bad.Add("в крошках нет имени архива");
            if (string.IsNullOrEmpty(Str(report.ide, "proj"))) bad.Add("в доке нет имени проекта");
            if (string.IsNullOrEmpty(Str(report.ide, "kind"))) bad.Add("в доке нет типа архива");
            if ((Str(report.ide, "side") ?? "").Trim().Length == 0) bad.Add("панель проекта без заголовка");
            if ((Str(report.ide, "caret") ?? "").IndexOf("Стр", StringComparison.Ordinal) < 0 &&
                (Str(report.ide, "caret") ?? "").IndexOf("строк", StringComparison.Ordinal) < 0)
            {
                bad.Add("в статус-баре пусто: " + Str(report.ide, "caret"));
            }
            if (!(Str(report.ide, "code") ?? "").EndsWith("px")) bad.Add("в статус-баре нет масштаба кода");
            if (!(Str(report.ide, "ui") ?? "").EndsWith("%")) bad.Add("в статус-баре нет масштаба интерфейса");
            if ((Str(report.ide, "jar") ?? "").IndexOf("jar", StringComparison.Ordinal) < 0) bad.Add("нет чипа собираемого jar");
            if (!Truthy(report.ide, "logo")) bad.Add("иконка приложения не подключена к интерфейсу");

            // Геометрия: док тонкой плашкой, две карточки в ряд, редактор не сжат, pills и статус-бар видны.
            // Верх 108, а не 70: в очень узком окне док переносится в две строки — это честный
            // отступ вместо «кнопки наезжают». То, что ни один блок не вылез за край и не наехал,
            // отдельно меряет Sweep ниже на четырёх ширинах.
            report.ideLayout = await Eval(core, "(function(){var g=RuinApp.ui().geo;return {dock:g.dock[1],side:g.side[0],stage:g.stage[0],strip:g.strip[1],paneW:g.pane[0],paneH:g.pane[1],foot:g.foot[1]};})()");
            if (!(Num(report.ideLayout, "dock") >= 40 && Num(report.ideLayout, "dock") <= 108)) bad.Add("док не той высоты: " + Snip(report.ideLayout));
            if (Num(report.ideLayout, "side") < 200) bad.Add("эксплорер уже 200 px: " + Snip(report.ideLayout));
            if (Num(report.ideLayout, "stage") < 400) bad.Add("карточка редактора уже 400 px: " + Snip(report.ideLayout));
            if (Num(report.ideLayout, "strip") < 24) bad.Add("строка pills файлов не отрисовалась: " + Snip(report.ideLayout));
            if (!(Num(report.ideLayout, "paneW") >= 380 && Num(report.ideLayout, "paneH") >= 150)) bad.Add("область кода сжалась: " + Snip(report.ideLayout));
            if (Num(report.ideLayout, "foot") < 20) bad.Add("статус-бар не отрисовался: " + Snip(report.ideLayout));

            // Эксплорер прижат к левому краю окна и стоит левее редактора — проверяем
            // координатами, глазами это не ловится: на снимке обе раскладки выглядят похоже.
            report.ideSide = await Eval(core, "(function(){var a=document.querySelector('.stage').getBoundingClientRect(),b=document.querySelector('aside').getBoundingClientRect();return {stageLeft:Math.round(a.left),stageRight:Math.round(a.right),sideLeft:Math.round(b.left),sideRight:Math.round(b.right),sideTop:Math.round(b.top),stageTop:Math.round(a.top)};})()");
            if (Num(report.ideSide, "sideLeft") > 4) bad.Add("эксплорер не у левого края окна: " + Snip(report.ideSide));
            if (Num(report.ideSide, "sideRight") > Num(report.ideSide, "stageLeft") + 2) bad.Add("эксплорер не слева от редактора: " + Snip(report.ideSide));
            if (Math.Abs(Num(report.ideSide, "sideTop") - Num(report.ideSide, "stageTop")) > 4) bad.Add("карточки не на одной линии: " + Snip(report.ideSide));

            // Ни одна видимая кнопка дока не должна обрезаться: иначе «Открыть» просто не видно.
            // Скрытые proj-only кнопки в ширину не считаются — их display:none, и окно они не занимают.
            report.ideDock = await Eval(core, "(function(){var w=window.innerWidth,n=0,b=document.querySelectorAll('.dock-right .btn,.dock-right .rb');" +
                "var vis=Array.prototype.filter.call(b,function(x){return x.getBoundingClientRect().width>1;});" +
                "Array.prototype.forEach.call(vis,function(x){var r=x.getBoundingClientRect();if(r.left>=0&&r.right<=w+1)n++;});" +
                "return {fit:n,total:vis.length,width:w,hidden:b.length-vis.length,open:Math.round(document.getElementById('open').getBoundingClientRect().right)};})()");
            if (!(Num(report.ideDock, "total") > 0 && Num(report.ideDock, "fit") == Num(report.ideDock, "total")))
                bad.Add("кнопки дока не помещаются в окно: " + Snip(report.ideDock));

            // Вёрстка рядами — числа, а не «нравится/не нравится». На Linux тот же CSS
            // рисуется другим движком и другим шрифтом (DejaVu вместо Segoe UI), и оттуда
            // пришли жалобы «наезд кнопок, даже на весь экран». Здесь базовая линия Windows:
            // если наезд появится в общем коде, он виден до релиза, а не после.
            report.layoutRows = await Eval(core, "RuinApp.layout()");
            if (!Truthy(Prop(report.layoutRows, "gap"), "ok"))
                bad.Add("движок не понимает flex-gap: " + Snip(Prop(report.layoutRows, "gap")));
            foreach (var c in Arr(report.layoutRows, "clash")) bad.Add("вёрстка: " + c);
            foreach (var s in Arr(report.layoutRows, "spill")) bad.Add("вёрстка: " + s);

            // Split: байткод правой колонкой рядом с исходником.
            report.ideSplit = await Eval(core, "(function(){RuinApp.mode('dis');return RuinApp.ui();})()");
            if (!(Truthy(report.ideSplit, "split") && Str(report.ideSplit, "mode") == "dis" &&
                  Str(report.ideSplit, "modeOn") == "vmSplit" && Num(report.ideSplit, "chars") > 0))
            {
                bad.Add("split-режим с байткодом не открывается: " + Snip(report.ideSplit));
            }
            report.ideSplitGeo = await Eval(core, "(function(){var g=RuinApp.ui().geo;return {splitW:g.splitpane[0],splitH:g.splitpane[1],paneW:g.pane[0],boxW:g.box[0]};})()");
            if (!(Num(report.ideSplitGeo, "splitW") > 80 && Num(report.ideSplitGeo, "splitH") > 100)) bad.Add("колонка байткода не отрисовалась: " + Snip(report.ideSplitGeo));
            if (Num(report.ideSplitGeo, "paneW") < 240) bad.Add("с split исходник сжат: " + Snip(report.ideSplitGeo));
            report.ideFolded = await Eval(core, "(function(){RuinApp.mode('src');return RuinApp.ui();})()");
            if (Truthy(report.ideFolded, "split") || Truthy(report.ideFolded, "bottom")) bad.Add("split не сворачивается в «Исходник»: " + Snip(report.ideFolded));

            // Ящик под редактором: остальные виды (класс, строки, связи, правки, сравнение).
            report.ideBottom = await Eval(core, "(function(){RuinApp.tab('info');return RuinApp.ui();})()");
            if (!(Truthy(report.ideBottom, "bottom") && !Truthy(report.ideBottom, "split") &&
                  Num(report.ideBottom, "btabs") >= 6 && Num(report.ideBottom, "chars") > 0))
            {
                bad.Add("панель с видами не открывается: " + Snip(report.ideBottom));
            }
            await Eval(core, "RuinApp.mode('src')");

            report.ideTabs = await Eval(core, "(function(){var a=RuinApp.info().tabs;RuinApp.closeFile();return {before:a,after:RuinApp.info().tabs};})()");
            if (!(Num(report.ideTabs, "before") >= 1 && Num(report.ideTabs, "after") == Num(report.ideTabs, "before") - 1))
            {
                bad.Add("вкладка файла не закрывается: " + Snip(report.ideTabs));
            }
            await Eval(core, "RuinApp.openFirstClass()");

            // Вкладка «Градиент»: свой экран, опорные цвета, текст и строка кодов &#RRGGBB.
            // Считаем длину вывода и совпадение DOM с движком — на глаз строка выглядит
            // одинаково и с потерянным пробелом, и с усреднённым первым знаком.
            report.grad = await Eval(core, "(function(){RuinApp.shell('grad');return RuinApp.gradient({stops:['#22aa66','#ff66aa'],text:'Feather Hub'});})()");
            if (Str(report.grad, "out") == null) bad.Add("градиент не ответил: " + Snip(report.grad));
            else
            {
                if (!Truthy(report.grad, "ok")) bad.Add("движок забраковал цвета вкладки: " + Snip(report.grad));
                if (!Truthy(report.grad, "screen")) bad.Add("вкладка «Градиент» не отрисовалась: " + Snip(report.grad));
                if (!Truthy(report.grad, "domSync")) bad.Add("экран разошёлся с выводом движка: " + Snip(report.grad));
                if (Str(report.grad, "first") != "#22aa66" || Str(report.grad, "last") != "#ff66aa")
                    bad.Add("концы градиента не равны выбранным цветам: " + Snip(report.grad));
                int glen = (Str(report.grad, "out") ?? "").Length;
                if (glen != 11 * 8 + 11) bad.Add("длина вывода не 8 символов кода на знак: " + glen);
                int altlen = (Str(report.grad, "alt") ?? "").Length;
                if (altlen != 11 * 14) bad.Add("второй формат не 14 символов на знак: " + altlen);
            }
            report.gradDom = await Eval(core, @"(function(){var g=document.querySelector('.grad');if(!g)return {none:1};
              return {hex:g.querySelectorAll('.hexin').length,picks:g.querySelectorAll('input[type=color]').length,
                      spans:g.querySelectorAll('.gprev span').length,copy:g.innerText.indexOf('Копировать')>=0,
                      out:(g.querySelector('.gout')||{}).value||''};})()");
            if (Num(report.gradDom, "hex") != 2) bad.Add("на вкладке не два hex-поля: " + Snip(report.gradDom));
            if (Num(report.gradDom, "picks") != 2) bad.Add("на вкладке не две пипетки: " + Snip(report.gradDom));
            if (Num(report.gradDom, "spans") != 11) bad.Add("превью раскрашено не по знаку: " + Snip(report.gradDom));
            if (!Truthy(report.gradDom, "copy")) bad.Add("кнопки «Копировать» на вкладке нет");
            if ((Str(report.gradDom, "out") ?? "") != (Str(report.grad, "out") ?? ""))
                bad.Add("поле вывода не совпало со счётом: " + Snip(report.gradDom));

            // Первый запуск: сохранённых настроек нет, и поля обязаны быть заполнены дефолтами.
            // До PR #1 (OnixNine) пустой CFG.grad давал [undefined, undefined] → две пустые строки:
            // вкладка открывалась чистой, и «градиент не работает» было нечем проверить. Сюда
            // заходим, сняв CFG.grad целиком, и обязательно возвращаем то, что было.
            report.gradFirst = await Eval(core, @"(function(){
              var was=(RuinApp.settings().cfg||{}).grad;
              RuinApp.setOption('grad',null);var r=RuinApp.gradient(null);
              var v=[].map.call(document.querySelectorAll('.grad .hexin'),function(i){return i.value;}).join(',');
              RuinApp.setOption('grad',was);RuinApp.gradient(null);
              return {vals:v,fields:v.split(',').length,ok:r.ok,out:r.out.length,stops:(r.stops||[]).join(',')};})()");
            if (Num(report.gradFirst, "fields") != 2 || Str(report.gradFirst, "vals") != "#54daf4,#545eb6")
                bad.Add("при первом запуске поля цвета пустые: " + Snip(report.gradFirst));
            if (!Truthy(report.gradFirst, "ok") || Num(report.gradFirst, "out") != 11 * 8 + 11)
                bad.Add("при первом запуске вывод не посчитан: " + Snip(report.gradFirst));

            // rev9: MiniMessage — компактный <gradient:...> для Paper/Adventure, его просят в чате
            // студии. Формат переключается, а не добавляется вторым полем: out = выбранное, hex —
            // прежняя посимвольная строка, она обязана остаться доступной. Регистр hex по умолчанию
            // заглавный, как в code(): тег сверяется целиком, «похоже на градиент» тут ничего не значит.
            report.gradMm = await Eval(core, @"(function(){
              var r=RuinApp.gradient({format:'mini',stops:['#22aa66','#ff66aa'],text:'Feather Hub'});
              var g=document.querySelector('.grad .gout');
              return {ok:r.ok,format:r.format,out:r.out,hex:r.hex,mm:r.mm,domSync:r.domSync,
                      screen:g?g.value:null};})()");
            if (!Truthy(report.gradMm, "ok")) bad.Add("MiniMessage забракован движком: " + Snip(report.gradMm));
            if (Str(report.gradMm, "format") != "mini") bad.Add("формат не переключился на MiniMessage: " + Snip(report.gradMm));
            if ((Str(report.gradMm, "out") ?? "") != "<gradient:#22AA66:#FF66AA>Feather Hub</gradient>")
                bad.Add("MiniMessage собран не так: " + Snip(report.gradMm));
            if ((Str(report.gradMm, "hex") ?? "").Length != 11 * 8 + 11)
                bad.Add("старая посимвольная строка пропала при MiniMessage: " + Snip(report.gradMm));
            if (!Truthy(report.gradMm, "domSync") || (Str(report.gradMm, "screen") ?? "") != (Str(report.gradMm, "out") ?? ""))
                bad.Add("поле вывода не показало MiniMessage: " + Snip(report.gradMm));

            // '<' в тексте открывает тег, поэтому по умолчанию он и обратный слэш экранируются —
            // ровно как написано в справочнике MiniMessage. Галочка «не экранировать» — осознанное
            // исключение: человек вставляет свои теги. Проверка на живом тексте 'a<b\c'.
            report.gradMmEsc = await Eval(core, @"(function(){
              var a=RuinApp.gradient({text:'a<b\\c'});
              var e=document.querySelector('.grad .gescape');
              return {out:a.out,checked:!!(e&&e.checked),disabled:!!(e&&e.disabled)};})()");
            if ((Str(report.gradMmEsc, "out") ?? "") != "<gradient:#22AA66:#FF66AA>a\\<b\\\\c</gradient>")
                bad.Add("MiniMessage не экранировал < или \\: " + Snip(report.gradMmEsc));
            if (Truthy(report.gradMmEsc, "checked") || Truthy(report.gradMmEsc, "disabled"))
                bad.Add("галочка «не экранировать» при MiniMessage не в рабочем состоянии: " + Snip(report.gradMmEsc));

            report.gradMmRaw = await Eval(core, @"(function(){
              var e=document.querySelector('.grad .gescape');if(!e)return {none:1};
              e.click();var r=RuinApp.gradient(null);
              return {checked:e.checked,escape:r.escape,out:r.out};})()");
            if (!Truthy(report.gradMmRaw, "checked") || Truthy(report.gradMmRaw, "escape"))
                bad.Add("галочка «не экранировать» не отключила экранирование: " + Snip(report.gradMmRaw));
            if ((Str(report.gradMmRaw, "out") ?? "") != "<gradient:#22AA66:#FF66AA>a<b\\c</gradient>")
                bad.Add("при выключенном экранировании текст изменён: " + Snip(report.gradMmRaw));

            // Переключатель в интерфейсе, а не только в API: клик по «MiniMessage» и обратно по
            // «&#RRGGBB». Человек пользуется кнопкой, и именно кнопка обязана менять вывод.
            report.gradMmUi = await Eval(core, @"(function(){
              RuinApp.gradient({text:'Feather Hub',escape:true});
              var b=document.querySelector('.grad .gfmtbtn[data-fmt=mini]');if(!b)return {none:1};
              b.click();var r=RuinApp.gradient(null);
              var on=b.classList.contains('on');
              var h=document.querySelector('.grad .gfmtbtn[data-fmt=hex]');if(h)h.click();
              var back=RuinApp.gradient(null);
              return {format:r.format,on:on,back:back.format,backHex:back.hex};})()");
            if (Str(report.gradMmUi, "format") != "mini" || !Truthy(report.gradMmUi, "on"))
                bad.Add("переключатель не включил MiniMessage: " + Snip(report.gradMmUi));
            if (Str(report.gradMmUi, "back") != "hex" || (Str(report.gradMmUi, "backHex") ?? "").Length != 11 * 8 + 11)
                bad.Add("переключатель не вернул &#RRGGBB: " + Snip(report.gradMmUi));

            // Дальше проверки rev8 снова ждут посимвольный формат.
            await Eval(core, "RuinApp.gradient({format:'hex',escape:true,text:'Feather Hub',stops:['#54daf4','#545eb6']})");

            // Тот же замер рядами, но внутри вкладки: в rev9 к градиенту добавились строки формата,
            // и именно они могли сдвинуть кнопки. Для Linux это прямой ответ на «наезд кнопок».
            report.layoutGrad = await Eval(core, "RuinApp.layout()");
            foreach (var c in Arr(report.layoutGrad, "clash")) bad.Add("вёрстка «Градиента»: " + c);
            foreach (var s in Arr(report.layoutGrad, "spill")) bad.Add("вёрстка «Градиента»: " + s);

            // Копирование засчитываем только с доказательством: след нативной записи в буфер,
            // true от синхронного execCommand или разрешённый промис clipboard-API.
            report.gradCopy = await Eval(core, "RuinApp.gradient('copy')");
            await Task.Delay(300);
            report.gradClip = await Eval(core, "window.__GRADCLIP||{none:1}");
            report.gradClipHost = new { err = Clip.Err, chars = Clip.Text.Length, want = (Str(report.gradCopy, "out") ?? "").Length };
            bool clipProof = Str(report.gradCopy, "proof") switch
            {
                "host" => Clip.Err.Length == 0 && Clip.Text == (Str(report.gradCopy, "out") ?? "") && Clip.Text.Length > 0,
                "execCommand" => Truthy(report.gradCopy, "copied"),
                "clipboard" => Truthy(report.gradClip, "ok"),
                _ => false,
            };
            if (!clipProof) bad.Add("копирование не подтверждено: " + Snip(report.gradCopy) + " / " + Snip(report.gradClipHost) + " / " + Snip(report.gradClip));

            // Кнопка «Копировать» обязана отдавать ровно то, что показывает поле. Поэтому
            // MiniMessage-дорога проверяется целиком: включаем формат НАСТОЯЩИМ кликом по
            // переключателю, читаем поле, жмём «Копировать» и сверяем буфер с тегом. «нажал
            // MiniMessage — получил строку кодов» это тот же класс бага, что и «скопировано»
            // без копирования. Доказательство то же: след нативной записи, execCommand или
            // выполненный промис clipboard.
            report.gradMmCopy = await Eval(core, @"(function(){
              var b=document.querySelector('.grad .gfmtbtn[data-fmt=mini]');if(b)b.click();
              var want=(document.querySelector('.grad .gout')||{}).value||'';
              var c=RuinApp.gradient('copy');
              return {want:want,format:c.format,out:c.out,proof:c.proof,copied:c.copied,mm:c.mm};})()");
            await Task.Delay(300);
            string mmWant = Str(report.gradMmCopy, "want") ?? "";
            report.gradMmClip = await Eval(core, "window.__GRADCLIP||{none:1}");
            report.gradMmClipHost = new { err = Clip.Err, chars = Clip.Text.Length, want = mmWant.Length };
            bool mmProof = Str(report.gradMmCopy, "proof") switch
            {
                "host" => Clip.Err.Length == 0 && Clip.Text == mmWant && Clip.Text.Length > 0,
                "execCommand" => Truthy(report.gradMmCopy, "copied"),
                "clipboard" => Truthy(report.gradMmClip, "ok") && Num(report.gradMmClip, "n") == mmWant.Length,
                _ => false,
            };
            if (!mmProof) bad.Add("копирование MiniMessage не подтверждено: " + Snip(report.gradMmCopy) + " / " + Snip(report.gradMmClipHost) + " / " + Snip(report.gradMmClip));
            if (mmWant != "<gradient:#54DAF4:#545EB6>Feather Hub</gradient>")
                bad.Add("в MiniMessage-формате поле показало не тег: " + Snip(report.gradMmCopy));

            // Обратный клик к посимвольному формату — он нужен всем проверкам ниже.
            await Eval(core, @"(function(){var h=document.querySelector('.grad .gfmtbtn[data-fmt=hex]');if(h)h.click();return (RuinApp.gradient(null).format);})()");

            // Битый цвет обязан быть виден, а не молча подменён чёрным.
            report.gradBad = await Eval(core, "RuinApp.gradient({a:'не цвет'})");
            if (Truthy(report.gradBad, "ok") || string.IsNullOrEmpty(Str(report.gradBad, "error")))
                bad.Add("битый цвет не назван ошибкой: " + Snip(report.gradBad));
            if (!string.IsNullOrEmpty(Str(report.gradBad, "out")) || !string.IsNullOrEmpty(Str(report.gradBad, "alt")) ||
                !string.IsNullOrEmpty(Str(report.gradBad, "mm")))
                bad.Add("при битом цвете поля вывода не пусты: " + Snip(report.gradBad));

            // rev8: несколько опорных цветов. Проверяем настоящей кнопкой, а не только счётчиком:
            // поля должны появиться в DOM, а вывод остаться той же длины — 8 символов на знак,
            // сколько бы цветов ни было. Иначе «Добавить Цвета» добавляла бы только путаницу.
            await Eval(core, "RuinApp.gradient({stops:['#54daf4','#545eb6'],text:'Feather Hub'})");
            report.gradAdd = await Eval(core, @"(function(){var g=document.querySelector('.grad');if(!g)return {none:1};
              var b=g.querySelector('.gadd');if(!b)return {noadd:1};b.click();b.click();var r=RuinApp.gradient(null);
              return {n:r.count,fmt:r.format,fields:g.querySelectorAll('.hexin').length,picks:g.querySelectorAll('input[type=color]').length,
                      dels:g.querySelectorAll('.gdel:not([hidden])').length,ok:r.ok,chars:r.hex.length,alt:r.alt.length,
                      mm:(String(r.mm).match(/#[0-9a-fA-F]{6}/g)||[]).join(','),
                      st:(r.stops||[]).map(function(c){return String(c).toUpperCase();}).join(','),
                      first:r.first,last:r.last};})()");
            if (Num(report.gradAdd, "n") != 4) bad.Add("кнопка «Добавить Цвета» не добавила цвета: " + Snip(report.gradAdd));
            if (Num(report.gradAdd, "fields") != 4 || Num(report.gradAdd, "picks") != 4)
                bad.Add("новых полей цвета в DOM нет: " + Snip(report.gradAdd));
            if (Num(report.gradAdd, "dels") != 4) bad.Add("лишние цвета нельзя убрать крестиком: " + Snip(report.gradAdd));
            if (!Truthy(report.gradAdd, "ok")) bad.Add("движок забраковал несколько цветов: " + Snip(report.gradAdd));
            // Длина в 8 символов на знак относится к посимвольному &#RRGGBB, поэтому фиксируем, что
            // проверка идёт именно в этом формате: в mini на знаке кода нет вовсе.
            if (Str(report.gradAdd, "fmt") != "hex") bad.Add("многоцветная проверка пошла не в &#RRGGBB: " + Snip(report.gradAdd));
            if (Num(report.gradAdd, "chars") != 11 * 8 + 11) bad.Add("при нескольких цветах съехала длина вывода: " + Snip(report.gradAdd));
            if (Num(report.gradAdd, "alt") != 11 * 14) bad.Add("второй формат при нескольких цветах не 14 на знак: " + Snip(report.gradAdd));
            if (Str(report.gradAdd, "first") != "#54daf4" || Str(report.gradAdd, "last") != "#f4a83d")
                bad.Add("концы многоцветного градиента не равны первому и последнему опорному: " + Snip(report.gradAdd));
            // Тег MiniMessage интерполирует сам, поэтому в нём обязаны лежать ВСЕ опорные цвета
            // по порядку: потерянный третий дал бы на сервере другой градиент, чем на экране.
            // В теге hex заглавные (как в code()), опорные цвета человек печатает строчными —
            // сравниваем в одном регистре, иначе проверка падала бы на регистре, а не на сути.
            if (Str(report.gradAdd, "mm") != Str(report.gradAdd, "st"))
                bad.Add("в MiniMessage-теге не тот список цветов: " + Snip(report.gradAdd));
            if (Str(report.gradAdd, "mm") != "#54DAF4,#545EB6,#F45D9E,#F4A83D")
                bad.Add("кнопка «Добавить Цвета» не попала в MiniMessage-тег: " + Snip(report.gradAdd));

            // Крестик в строке — обратная операция: цвет и поле должны исчезнуть.
            report.gradDel = await Eval(core, @"(function(){var g=document.querySelector('.grad');if(!g)return {none:1};
              var d=g.querySelector('.gdel:not([hidden])');if(!d)return {nodes:1};d.click();var r=RuinApp.gradient(null);
              return {n:r.count,fields:g.querySelectorAll('.hexin').length,ok:r.ok,
                      mm:(String(r.mm).match(/#[0-9a-fA-F]{6}/g)||[]).length,st:(r.stops||[]).length};})()");
            if (Num(report.gradDel, "n") != 3 || Num(report.gradDel, "fields") != 3)
                bad.Add("крестик не убрал цвет: " + Snip(report.gradDel));
            if (!Truthy(report.gradDel, "ok")) bad.Add("после удаления цвета вывод забракован: " + Snip(report.gradDel));
            if (Num(report.gradDel, "mm") != Num(report.gradDel, "st") || Num(report.gradDel, "mm") != 3)
                bad.Add("крестик не убрал цвет из MiniMessage-тега: " + Snip(report.gradDel));

            // Кнопка «Домой» из вкладки: в rev7 она только ставила флаг, а show() рисовал ту же
            // вкладку. Проверяем настоящим кликом и что на экране действительно главная.
            await Eval(core, "RuinApp.gradient({stops:['#54daf4','#545eb6']})");
            report.homeBtn = await Eval(core, @"(function(){var b=document.getElementById('btnHome');if(!b)return {none:1};b.click();
              var s=RuinApp.shell();return {shell:s.shell,home:s.home,hero:!!document.querySelector('.home .hero'),
                      grad:!!document.querySelector('.grad')};})()");
            if (Str(report.homeBtn, "shell") != "de" || !Truthy(report.homeBtn, "home") ||
                !Truthy(report.homeBtn, "hero") || Truthy(report.homeBtn, "grad"))
            {
                bad.Add("кнопка «Домой» из «Градиента» не ведёт на главную страницу: " + Snip(report.homeBtn));
            }
            await Eval(core, "RuinApp.goHome(false)");
            await Eval(core, "RuinApp.shell('de')");
            report.gradLeft = await Eval(core, "({grad:!!document.querySelector('.grad'),mode:RuinApp.info().shell})");
            if (Truthy(report.gradLeft, "grad")) bad.Add("экран градиента остался в DOM после возврата в декомпилятор");
            if (Str(report.gradLeft, "mode") != "de") bad.Add("из «Градиента» не вернулись в декомпилятор: " + Snip(report.gradLeft));
        }

        private static object JarMarker(string dir, bool search)
        {
            try
            {
                var file = Directory.GetFiles(dir, "*-ruin.jar").OrderByDescending(File.GetLastWriteTime).FirstOrDefault();
                if (file == null) return new { file = (string)null, hasMarker = false };
                byte[] bytes = File.ReadAllBytes(file);
                byte[] needle = Encoding.UTF8.GetBytes("RUIN-SELFTEST");
                bool found = false;
                if (search)
                {
                    for (int i = 0; i + needle.Length <= bytes.Length; i++)
                    {
                        bool hit = true;
                        for (int j = 0; j < needle.Length; j++) if (bytes[i + j] != needle[j]) { hit = false; break; }
                        if (hit) { found = true; break; }
                    }
                }
                return new { file = Path.GetFileName(file), bytes = bytes.Length, hasMarker = found };
            }
            catch (Exception ex) { return new { error = ex.Message, hasMarker = false }; }
        }

        private static string Str(object o, string key)
        {
            if (o is JsonElement je && je.ValueKind == JsonValueKind.Object &&
                je.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String) return v.GetString();
            return null;
        }

        private static double Num(object o, string key)
        {
            if (o is JsonElement je && je.ValueKind == JsonValueKind.Object &&
                je.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Number) return v.GetDouble();
            return 0;
        }

        private static bool Truthy(object o, string key)
        {
            if (o is JsonElement je)
            {
                if (je.ValueKind != JsonValueKind.Object) return false;
                if (je.TryGetProperty(key, out var v))
                {
                    return v.ValueKind == JsonValueKind.True ||
                           (v.ValueKind == JsonValueKind.Number && v.GetDouble() > 0);
                }
                return false;
            }
            // значение построено на C# стороне (анонимный объект), а не прислано со страницы
            var prop = o?.GetType().GetProperty(key);
            if (prop == null) return false;
            return prop.GetValue(o) switch
            {
                bool b => b,
                int i => i > 0,
                long l => l > 0,
                double d => d > 0,
                null => false,
                _ => true,
            };
        }

        /// <summary>Список строк из отчёта страницы: пустой — значит проблемы нет.</summary>
        private static List<string> Arr(object o, string key)
        {
            var res = new List<string>();
            if (o is JsonElement je && je.ValueKind == JsonValueKind.Object &&
                je.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Array)
            {
                foreach (var it in v.EnumerateArray())
                    res.Add(it.ValueKind == JsonValueKind.String ? it.GetString() : it.GetRawText());
            }
            return res;
        }

        /// <summary>
        /// Вёрстка рядами при разной ширине окна. Жалоба тестировщика — «наезд кнопок,
        /// даже когда окно развёрнуто», а одиночный замер видит один размер. Здесь тот же
        /// RuinApp.layout(), что и в основном шаге, но на четырёх ширинах: Problems пишутся
        /// с пометкой "@NNNpx", чтобы было видно, на каком именно размере ряд рассыпался.
        /// Размер и оболочка возвращаются как были — шаги после прогона не должны их заметить.
        /// </summary>
        public static async Task Sweep(CoreWebView2 core, Form form, Report rep)
        {
            rep.uiProblems ??= new List<string>();
            var cp = form.ClientSize;
            // Анимация входа сдвигает getBoundingClientRect на translateY, и замер «той же линии»
            // дал бы фантомное наложение. На время прогона кадр замораживается, после — отпускается.
            await Eval(core, "document.documentElement.classList.add('notrans')");
            var wasShell = Str(await Eval(core, "(function(){return {s:RuinApp.shell().shell};})()"), "s");
            var wasHome = Str(await Eval(core, "(function(){return {h:RuinApp.homeInfo().home?'1':'0'};})()"), "h") == "1";
            // Меряем одну и ту же раскладку: Ui оставляет после себя «Проект», а там другой набор
            // рядов, и его проблемы смешались бы с декомпилятором. Градиент — вторая оболочка дока,
            // у него свои ряды (.grad .gbar, .grad .gcolor), их в «de» не измерить: скрытые блоки
            // не дают прямоугольников. Поэтому прогоняем обе оболочки.
            // Плотность берём из того же переключателя, что и настройки: «Просторная» даёт --pad 1.22
            // и шрифт 15px, т. е. тот же ряд на ~20% шире. Именно на этом ловили «наезд кнопок»,
            // когда окно развёрнуто, но интерфейс крупный.
            var seen = new List<object>();
            foreach (var shell in new[] { "home", "de", "grad" })
            {
                // Главная мерится первой: на ней другой набор рядов (.hero-*, .home-foot), и без
                // отдельного захода их было не измерить — RuinApp.shell() в home не приводит.
                await Eval(core, "RuinApp.shell('" + (shell == "home" ? "de" : shell) + "')");
                await Eval(core, "RuinApp.goHome(" + (shell == "home" ? "true" : "false") + ")");
                foreach (var dens in new[] { "normal", "roomy" })
                {
                    await Eval(core, "document.documentElement.setAttribute('data-density','" + dens + "')");
                    foreach (int w in new[] { 2560, 1900, 1400, 1050 })
                    {
                        try { form.ClientSize = new System.Drawing.Size(w, Math.Max(620, cp.Height)); } catch { }
                        for (int pump = 0; pump < 3; pump++) { Application.DoEvents(); await Task.Delay(70); }
                        var r = await Eval(core, @"(function(){var l=RuinApp.layout();var d=l.rows.filter(function(x){return x.sel==='.dock';})[0];
                          // deep — кто именно занимает место в группе: имя, смещение, ширина и строка ряда.
                          // Без него видно только «док лёг в две строки», но не видно, из-за какой кнопки.
                          var deep=['.dock-left','.dock-center','.dock-right'].map(function(s){var o=RuinApp.layout(s);
                            return o?s.slice(1)+'['+o.kids.map(function(k){return k.n+'@'+k.x+'+'+k.w+(k.line>0?('#'+k.line):'');}).join(' ')+']':'';}).join(' ');
                          return {vw:l.vw,clash:l.clash,spill:l.spill,roll:l.roll,dockLines:d?d.lines:0,dockH:d?d.h:0,deep:deep,
                          rows:l.rows.map(function(x){return x.sel+':'+x.w+'x'+x.h+(x.lines>1?('/'+x.lines+'стр'):'');}).join(' ')};})()");
                        int vw = (int)Math.Round(Num(r, "vw"));
                        int dockLines = (int)Math.Round(Num(r, "dockLines"));
                        var clash = Arr(r, "clash");
                        var spill = Arr(r, "spill");
                        // roll — это полосы со своей прокруткой (.tabs): контент не потерян, до него
                        // доезжают скроллом, поэтому в проблемы не пишем, но в отчёте оставляем видно.
                        seen.Add(new { shell, dens, client = w, css = vw, clash = clash.Count, spill = spill.Count, roll = Arr(r, "roll").Count, dock = dockLines, lines = (int)Math.Round(Num(r, "dockH")), deep = Str(r, "deep"), rows = Str(r, "rows") });
                        foreach (var c in clash) rep.uiProblems.Add("вёрстка " + shell + "/" + dens + " @" + vw + "px: " + c);
                        foreach (var s in spill) rep.uiProblems.Add("вёрстка " + shell + "/" + dens + " @" + vw + "px: " + s);
                        // Главное по его жалобе: в реально развёрнутом окне док обязан остаться
                        // одной строкой. Экран здесь 2560×1600 при 150% — это 1707 CSS px, и
                        // прежний порог «клиент 1900 px» (= 1267 CSS) его окна не касался, поэтому
                        // меряем по CSS-ширине: всё, что шире 1700 px, считается полным экраном.
                        // В тесном окне перенос разрешён — это лучше обрезанных кнопок, но шапка
                        // IDE от этого растёт, поэтому порог проверяем отдельно.
                        if (vw >= 1700 && shell == "de" && dockLines > 1)
                            rep.uiProblems.Add("док на полном экране (" + vw + " CSS px) лёг в " + dockLines + " строки (" + dens + ")");
                    }
                }
                await Eval(core, "document.documentElement.setAttribute('data-density','normal')");
            }
            if (!string.IsNullOrEmpty(wasShell)) await Eval(core, "RuinApp.shell('" + wasShell + "')");
            await Eval(core, "RuinApp.goHome(" + (wasHome ? "true" : "false") + ")");
            await Eval(core, "document.documentElement.classList.remove('notrans')");
            try { form.ClientSize = cp; } catch { }
            for (int pump = 0; pump < 2; pump++) { Application.DoEvents(); await Task.Delay(60); }
            rep.layoutSweep = seen;
        }

        /// <summary>
        /// rev10: плавность. Геометрия не доказывает, что анимации работают, поэтому тут три
        /// проверки: имена keyframes реально разрешаются в стилях, у кнопки объявлен переход по
        /// transform, и на середине твина браузер ведёт список запущенных анимаций. Твин окна
        /// идёт 0.26 с, поэтому первый снимок — через 110 мс после открытия, второй — когда всё
        /// уже должно лечь. Отдельно сверяем, что .notrans глушит переходы: иначе замеры вёрстки
        /// и снимки ловили бы кадр «в полёте».
        /// </summary>
        public static async Task Motion(CoreWebView2 core, Report rep)
        {
            rep.uiProblems ??= new List<string>();
            var before = await Eval(core, "RuinApp.motion()");
            rep.motion = before;
            var miss = Arr(before, "kfMissing");
            if (miss.Count > 0) rep.uiProblems.Add("анимации: keyframes не найдены — " + string.Join(", ", miss));
            if (!Truthy(before, "tween"))
                rep.uiProblems.Add("анимации: у кнопки нет живого перехода по transform (property=" + (Str(before, "tprop") ?? "?") + ", duration=" + (Str(before, "tdur") ?? "?") + ")");

            await Eval(core, "RuinApp.motionOpen()");
            await Task.Delay(110);
            var mid = await Eval(core, "RuinApp.motion()");
            await Task.Delay(500);
            var after = await Eval(core, "RuinApp.motion()");
            await Eval(core, "RuinApp.motionClose()");
            rep.motionLive = new
            {
                liveMid = (int)Math.Round(Num(mid, "live")),
                liveEnd = (int)Math.Round(Num(after, "live")),
                opacityMid = Str(mid, "dlgOpacity"),
                opacityEnd = Str(after, "dlgOpacity"),
                names = Arr(mid, "names")
            };
            if (!Truthy(mid, "api")) { rep.motionSkipped = "нет document.getAnimations"; return; }
            if ((int)Math.Round(Num(mid, "live")) == 0)
                rep.uiProblems.Add("анимации: открытое окно не анимируется (getAnimations пуст)");
            string om = Str(mid, "dlgOpacity") ?? "", oe = Str(after, "dlgOpacity") ?? "";
            if (om.Length == 0 || oe.Length == 0) rep.uiProblems.Add("анимации: окно не отдало opacity при замере");
            else if (om == "1") rep.uiProblems.Add("анимации: окно на середине твина уже непрозрачно (opacity=" + om + ")");
            else if (oe != "1") rep.uiProblems.Add("анимации: окно так и не доехало до opacity 1 (" + oe + ")");

            var frozen = await Eval(core, "RuinApp.motion('freeze')");
            if (!Truthy(frozen, "frozenOk")) rep.uiProblems.Add("анимации: .notrans не глушит переходы");
            if (!Truthy(frozen, "after")) rep.uiProblems.Add("анимации: .notrans не снялся после замера");
        }

        /// <summary>Вложенный объект отчёта страницы — чтобы читать gap:{px:0}.</summary>
        private static JsonElement Prop(object o, string key)
        {
            if (o is JsonElement je && je.ValueKind == JsonValueKind.Object && je.TryGetProperty(key, out var v)) return v;
            return default;
        }

        /// <summary>
        /// Целостность .class в собранном jar. Правка восстановленного исходника обязана
        /// остаться в «Экспорт zip», а в архив должен лечь оригинальный байткод: если в
        /// записи .class лежат текст «package …», класс не откроет ни один декомпилятор —
        /// ровно на это жаловались до rev9.
        /// </summary>
        private static object ClassIntegrity(string dir)
        {
            try
            {
                var file = Directory.GetFiles(dir, "*-ruin.jar").OrderByDescending(File.GetLastWriteTime).FirstOrDefault();
                if (file == null) return new { file = (string)null, classes = 0, broken = 0, ok = false };
                int n = 0, bad = 0;
                string first = "";
                using (var zip = System.IO.Compression.ZipFile.OpenRead(file))
                {
                    foreach (var e in zip.Entries)
                    {
                        if (!e.FullName.EndsWith(".class", StringComparison.OrdinalIgnoreCase)) continue;
                        n++;
                        byte[] head = new byte[4];
                        int got = 0;
                        using (var s = e.Open())
                        {
                            while (got < 4)
                            {
                                int r = s.Read(head, got, 4 - got);
                                if (r <= 0) break;
                                got += r;
                            }
                        }
                        bool cafe = got == 4 && head[0] == 0xCA && head[1] == 0xFE && head[2] == 0xBA && head[3] == 0xBE;
                        if (!cafe)
                        {
                            bad++;
                            if (first == "") first = e.FullName + " = " + BitConverter.ToString(head);
                        }
                    }
                }
                return new { file = Path.GetFileName(file), classes = n, broken = bad, ok = n > 0 && bad == 0, firstBad = first };
            }
            catch (Exception ex) { return new { error = ex.Message, classes = 0, broken = 0, ok = false }; }
        }

        /// <summary>
        /// Снимки окна для режима --shots: selftest видит геометрию, но не картинку.
        /// Проходит тот же путь, что и кнопки, и ловит экран на каждой остановке.
        /// </summary>
        public static async Task Shots(CoreWebView2 core, Form form, string dir, string projDir, Report report)
        {
            try { Directory.CreateDirectory(dir); } catch { }
            // Кадр снимается замороженным: PrintWindow берёт то, что уже скомпоновано, и без
            // .notrans половина снимков ловила бы анимацию входа на середине (полупрозрачный док).
            await Eval(core, "document.documentElement.classList.add('notrans')");
            void Shot(string name)
            {
                string file = Path.Combine(dir, "shot-" + name + ".png");
                // PrintWindow берёт последний закомпонованный кадр: если WebView2 не успел
                // вывести новый, на снимке остаётся прошлый экран (ловил это на «Цветах»).
                // Кивок размера на 1 px + прокачка очереди сообщений заставляет движок
                // перерисовать клиентскую область до того, как мы что-то снимаем.
                try
                {
                    var cp = form.ClientSize;
                    form.ClientSize = new System.Drawing.Size(cp.Width, System.Math.Max(120, cp.Height - 1));
                    form.ClientSize = cp;
                }
                catch { }
                for (int pump = 0; pump < 6; pump++) { Application.DoEvents(); Thread.Sleep(60); }
                // PrintWindow иногда отдаёт false на конкретном кадре (композиция WebView2
                // как раз пересобиралась) — две попытки рядом снимают эту случайность.
                bool done = false;
                for (int attempt = 0; attempt < 3 && !done; attempt++) done = Capture(form, file);
                if (done) report.shots.Add(file);
                else Log.Write("снимок не вышел: " + name);
            }
            await Task.Delay(1400);
            // Стартап мог восстановить прошлую сессию с архивом — на главный экран
            // выходим явно, как по кнопке «Домой».
            await Eval(core, "RuinApp.goHome(true)");
            await Task.Delay(400);
            Shot("home");
            await Eval(core, "RuinApp.project('open')");
            await Task.Delay(500);
            Shot("proj-empty");
            // Мастер нового плагина — то же окно, что открывается кнопкой «Создать».
            await Eval(core, "RuinApp.project('wizard')");
            await Task.Delay(700);
            Shot("wizard");
            // Прокручиваем мастер вниз: там сводка пакета и список файлов с превью.
            // Крутится .page (у .body overflow скрыт, он только flex-контейнер).
            await Eval(core, "(function(){var b=document.querySelector('.dialog .page');if(b)b.scrollTop=b.scrollHeight;return 1;})()");
            await Task.Delay(450);
            Shot("wizard-files");
            await Eval(core, "(function(){var o=document.getElementById('overlay');o.hidden=true;o.innerHTML='';return 1;})()");
            string pom = Path.Combine(projDir, "pom.xml");
            if (!File.Exists(pom))
            {
                try { Directory.CreateDirectory(projDir); } catch { }
                await Eval(core, "RuinApp.project('scaffold',{dir:" + JsonSerializer.Serialize(projDir) + ",opts:{name:'demo-plugin'}})");
                for (int i = 0; i < 150 && !File.Exists(pom); i++) await Task.Delay(100);
            }
            await Eval(core, "RuinApp.project('load'," + JsonSerializer.Serialize(projDir) + ")");
            for (int i = 0; i < 100; i++)
            {
                await Task.Delay(100);
                if (Num(await Eval(core, "RuinApp.project()"), "files") > 0) break;
            }
            await Task.Delay(700);
            Shot("proj");
            // Кнопка «Создать проект» без системного диалога: мастер пишет туда,
            // что открыто как P.root — тот же путь, что у пользователя с «Обзор».
            // Родителем берём отдельную пустую папку, чтобы не засорять демо-проект.
            string wizParent = Path.Combine(Path.GetTempPath(), "RuinDE-selftest-wiz");
            string wizDir = Path.Combine(wizParent, "Shot-Plugin");
            try { Directory.CreateDirectory(wizParent); } catch { }
            try { if (Directory.Exists(wizDir)) Directory.Delete(wizDir, true); } catch { }
            // Мост fs пускает только в те папки, что разрешены в этом сеансе:
            // выбор через «Обзор» даёт грант сам, здесь даём его руками.
            Workspace.Grant(wizParent);
            await Eval(core, "RuinApp.project('load'," + JsonSerializer.Serialize(wizParent) + ")");
            await Task.Delay(400);
            await Eval(core, "RuinApp.project('wizard')");
            await Task.Delay(600);
            await Eval(core, "(function(){var i=document.querySelector('.dialog .row input');" +
                "if(i){i.value='shot-plugin';i.dispatchEvent(new Event('input',{bubbles:true}));}" +
                "var b=document.querySelectorAll('.dialog .foot button');if(b.length)b[b.length-1].click();return 1;})()");
            for (int i = 0; i < 100 && !File.Exists(Path.Combine(wizDir, "pom.xml")); i++) await Task.Delay(100);
            await Task.Delay(900);
            Shot("wizard-created");
            report.hasWizJar = File.Exists(Path.Combine(wizDir, "pom.xml"));
            // Счётчик строк в статусе не должен врать после открытия нового файла.
            report.caretAfterOpen = Str(await Eval(core, "({caret:(document.getElementById('caret')||{}).textContent||''})"), "caret");
            await Eval(core, "RuinApp.project('load'," + JsonSerializer.Serialize(projDir) + ")");
            for (int i = 0; i < 100; i++)
            {
                await Task.Delay(100);
                if (Num(await Eval(core, "RuinApp.project()"), "files") > 0) break;
            }
            await Eval(core, "RuinApp.project('build')");
            await Task.Delay(1600);
            Shot("building");
            for (int i = 0; i < 900; i++)
            {
                await Task.Delay(200);
                if (!Truthy(await Eval(core, "RuinApp.project()"), "running")) break;
            }
            await Task.Delay(500);
            Shot("built");

            // ---- раскладка и окно обновлений ------------------------------------
            // Эксплорер должен стоять левее редактора: колонки задаются порядком в
            // DOM, поэтому сверяем координаты, а не только смотрим на снимок.
            report.layout = await Eval(core, "(function(){var s=document.querySelector('.panel.side'),g=document.querySelector('.panel.stage');" +
                "if(!s||!g)return {side:-1,stage:-1,left:false};var a=s.getBoundingClientRect(),b=g.getBoundingClientRect();" +
                "return {side:Math.round(a.left),stage:Math.round(b.left),w:Math.round(a.width),left:a.right<=b.left+2};})()");

            // Живой прогон канала: если RUIN_UPDATE_API указывает на локальный
            // сервер-дубль (его поднимает test/update-server.cjs), страница сама
            // спрашивает оболочку, оболочка качает asset и сверяет SHA-256.
            // Наружу из самопроверки не ходим никогда — разрешён только 127.0.0.1.
            string updApi = Environment.GetEnvironmentVariable("RUIN_UPDATE_API") ?? "";
            if (updApi.Contains("127.0.0.1"))
            {
                await Eval(core, "RuinApp.update('fake',{state:'idle',events:0,pct:0,got:0,total:0,speed:0})");
                await Eval(core, "RuinApp.update('dialog')");   // открытое окно само запускает проверку
                for (int i = 0; i < 120; i++)
                {
                    await Task.Delay(250);
                    string st = Str(await Eval(core, "RuinApp.update('state')"), "state");
                    if (st == "available" || st == "latest" || st == "error") break;
                }
                Shot("upd-live-check");
                await Eval(core, "RuinApp.update('download')");
                for (int i = 0; i < 240; i++)
                {
                    await Task.Delay(250);
                    string st = Str(await Eval(core, "RuinApp.update('state')"), "state");
                    if (st == "ready" || st == "error") break;
                }
                await Task.Delay(400);
                report.updateLive = await Eval(core, "RuinApp.update('state')");
                Shot("upd-live-ready");
                await Eval(core, "RuinApp.update('close')");
                await Task.Delay(200);
                await Eval(core, "RuinApp.update('fake',{state:'idle',events:0,pct:0,got:0,total:0,speed:0,dialogOpen:false})");
            }

            // Для снимков без сети состояния канала подменяем руками.
            string fakeBase = JsonSerializer.Serialize(new
            {
                state = "available",
                current = Host.Version,
                repo = Updater.RepoFor(""),
                tag = "0.2.0",
                name = "Ruin DE 0.2.0",
                page = "https://github.com/" + Updater.RepoFor("") + "/releases/latest",
                published = "2026-11-27T09:00:00Z",
                asset = "Ruin-DE-0.2.0-win-x64.zip",
                kind = "zip",
                size = 1189808L,
                sha = "sha256:5833a4d150cb01414c09c361a59c6b5efcb4e89864f15744093665a0059f71f3",
                hasUpdate = true,
                notes = "- окно обновлений прямо в приложении\r\n" +
                        "- качаем asset из GitHub Releases, сверяем SHA-256\r\n" +
                        "- подмена только по кнопке, старый exe остаётся как Ruin-DE.exe.old",
                exe = Updater.ExePath,
                appDir = Updater.AppDir,
            });
            await Eval(core, "RuinApp.update('fake'," + fakeBase + ")");
            await Task.Delay(250);
            report.updateUi = await Eval(core, "RuinApp.update('chip')");
            Shot("upd-chip");
            await Eval(core, "RuinApp.update('dialog')");
            await Task.Delay(650);
            Shot("upd-available");
            await Eval(core, "RuinApp.update('fake',{state:'downloading',pct:46,got:547392,total:1189808,speed:314572})");
            await Task.Delay(400);
            Shot("upd-download");
            await Eval(core, "RuinApp.update('fake',{state:'ready',pct:100,got:1189808,shaOk:true," +
                "stagedExe:'C:\\\\Users\\\\demo\\\\AppData\\\\Local\\\\RuinDE\\\\update\\\\staged\\\\Ruin-DE.exe'})");
            await Task.Delay(400);
            Shot("upd-ready");
            await Eval(core, "RuinApp.update('close')");
            await Eval(core, "RuinApp.update('fake',{state:'idle',pct:0,got:0,total:0,speed:0,dialogOpen:false})");
            await Task.Delay(250);

            // --- вкладка «Градиент»: два цвета, текст и вывод кодов &#RRGGBB.
            // Оболочку возвращаем ту, что была: дальше по сценарию идёт проект с его сборкой,
            // и жёсткий возврат в "de" сбивал бы проверку перехода на ошибку компиляции.
            string shellBefore = Str(await Eval(core, "RuinApp.shell()"), "shell") ?? "de";
            await Eval(core, "RuinApp.shell('grad')");
            await Task.Delay(500);
            report.gradPage = await Eval(core, @"(function(){var g=document.querySelector('.grad');if(!g)return {none:1};
              return {hex:g.querySelectorAll('.hexin').length, picks:g.querySelectorAll('input[type=color]').length,
                      copy:g.innerText.indexOf('Копировать')>=0, prev:!!g.querySelector('.gprev'),
                      out:(g.querySelector('.gout')||{}).value||''};})()");
            Shot("grad");
            report.grad = await Eval(core, "RuinApp.gradient({a:'#55daf4',b:'#f45d9e',text:'Feather Hub'})");
            await Task.Delay(350);
            Shot("grad-colored");
            // rev8: четыре опорных цвета на экране и возврат кнопкой «Домой» прямо из вкладки.
            await Eval(core, "RuinApp.gradient({stops:['#54daf4','#f4a83d','#f45d9e','#545eb6'],text:'Feather Hub'})");
            await Task.Delay(300);
            Shot("grad-multi");
            report.homeBtn = await Eval(core, "(function(){var b=document.getElementById('btnHome');if(!b)return {none:1};" +
                "b.click();var s=RuinApp.shell();return {shell:s.shell,home:s.home,hero:!!document.querySelector('.home .hero')};})()");
            await Task.Delay(300);
            Shot("home-from-grad");
            await Eval(core, "RuinApp.goHome(false)");
            await Eval(core, "RuinApp.shell('grad')");
            await Eval(core, "RuinApp.gradient({stops:['#55daf4','#f45d9e'],text:'Feather Hub'})");
            await Task.Delay(250);
            report.gradCopy = await Eval(core, "RuinApp.gradient('copy')");
            await Task.Delay(400);
            // navigator.clipboard отвечает промисом: окно скрыто, и синхронно дождаться его
            // нельзя. Страница пишет итог в window.__GRADCLIP — читаем его отдельным прогодом.
            report.gradClip = await Eval(core, "window.__GRADCLIP||{none:1}");
            Shot("grad-copy");
            await Eval(core, "RuinApp.shell('" + shellBefore + "')");
            await Task.Delay(400);

            // Ошибки компиляции: ломаем сборку настоящим битым классом и проверяем,
            // что парсер собрал список проблем, а переход «файл:строка» открыл редактор.
            var srcHit = await Eval(core, "(function(){var l=RuinApp.project('find','src/main/java/'),f='';" +
                "for(var i=0;i<l.length;i++){if(l[i].indexOf('src/main/java/')===0){f=l[i];break;}}return {java:f};})()");
            string rel = Str(srcHit, "java") ?? "";
            string abs = Path.Combine(projDir, rel.Replace('/', Path.DirectorySeparatorChar));
            string broken = Path.Combine(Path.GetDirectoryName(abs) ?? projDir, "Broken.java");
            string pkg = "com.featheroff.demo";
            if (File.Exists(abs))
            {
                foreach (var line in File.ReadAllLines(abs))
                {
                    string t = line.Trim();
                    if (t.StartsWith("package ")) { pkg = t.Substring(8).TrimEnd(';', ' '); break; }
                }
            }
            try
            {
                File.WriteAllText(broken, "package " + pkg + ";\n\npublic class Broken {\n  public void x() { noSuchMethod(1); }\n}\n");
            }
            catch (Exception ex) { Log.Write("не записал Broken.java: " + ex.Message); }
            await Eval(core, "RuinApp.project('load'," + JsonSerializer.Serialize(projDir) + ")");
            await Task.Delay(600);
            await Eval(core, "RuinApp.project('build')");
            for (int i = 0; i < 900; i++)
            {
                await Task.Delay(200);
                if (!Truthy(await Eval(core, "RuinApp.project()"), "running")) break;
            }
            var errState = await Eval(core, "(function(){var p=RuinApp.project();var l=RuinApp.project('problems');" +
                "return {status:p.status,count:l.length,file:l.length?l[0].file:'',line:l.length?l[0].line:0,msg:l.length?l[0].msg:''};})()");
            string errFile = Str(errState, "file") ?? "";
            report.projErr = new
            {
                status = Str(errState, "status"),
                problems = Num(errState, "count"),
                file = errFile,
                line = Num(errState, "line"),
                msg = Str(errState, "msg"),
            };
            await Eval(core, "RuinApp.project('tab','prb')");
            await Task.Delay(400);
            Shot("problems");
            await Eval(core, "(function(){RuinApp.project('goto',{file:" + JsonSerializer.Serialize(errFile) +
                ",line:" + (Num(errState, "line") > 0 ? (int)Num(errState, "line") : 1) + "});return 1;})()");
            await Task.Delay(900);
            Shot("compile-error");
            var after = await Eval(core, "(function(){var p=RuinApp.project();var ta=document.querySelector('.editor textarea');" +
                "return {open:p.open,root:p.root,status:p.status,problems:p.problems,tab:p.tab," +
                "crumb:(document.getElementById('srcname')||{}).textContent||''," +
                "caret:ta?ta.selectionStart:-1};})()");
            report.projGoto = after;
            report.caretAfterGoto = Str(await Eval(core, "({caret:(document.getElementById('caret')||{}).textContent||''})"), "caret");
            try { if (File.Exists(broken)) File.Delete(broken); } catch { }
            await Eval(core, "RuinApp.project('load'," + JsonSerializer.Serialize(projDir) + ")");
            await Task.Delay(500);

            string brokenRel = broken.Length > projDir.Length
                ? broken.Substring(projDir.Length).TrimStart('\\', '/').Replace('\\', '/') : broken;
            var bad = new List<string>();
            if (report.shots.Count < 10) bad.Add("снимков меньше десяти: " + report.shots.Count);
            if (Str(report.grad, "out") == null) bad.Add("градиент не ответил: " + Snip(report.grad));
            else
            {
                string gout = Str(report.grad, "out") ?? "";
                // 8 символов префикса («&#RRGGBB») на каждый знак плюс сам текст: ни потери
                // пробела, ни лишнего &r в хвосте.
                if (gout.Length != (int)Num(report.grad, "units") * 8 + (int)Num(report.grad, "chars"))
                    bad.Add("длина вывода не 8 символов кода на знак: " + gout.Length + " — " + Snip(report.grad));
                if (Num(report.grad, "codes") != Num(report.grad, "units"))
                    bad.Add("кодов не по числу знаков: " + Snip(report.grad));
                if (Str(report.grad, "first") != "#55daf4") bad.Add("первый знак не началный цвет: " + Str(report.grad, "first"));
                if (Str(report.grad, "last") != "#f45d9e") bad.Add("последний знак не конечный цвет: " + Str(report.grad, "last"));
                if (!Truthy(report.grad, "screen")) bad.Add("вкладка «Градиент» не отрисовалась: " + Snip(report.grad));
                if (!Truthy(report.grad, "domSync")) bad.Add("экран разошёлся с выводом: " + Snip(report.grad));
            }
            if (Num(report.gradPage, "hex") != 2) bad.Add("на вкладке не два hex-поля: " + Snip(report.gradPage));
            if (!Truthy(report.gradPage, "copy")) bad.Add("кнопки «Копировать» на вкладке нет: " + Snip(report.gradPage));
            if (!Truthy(report.gradPage, "prev")) bad.Add("живого превью на вкладке нет: " + Snip(report.gradPage));
            // Копирование засчитываем только с доказательством: след нативной записи в буфер,
            // либо true от execCommand, либо разрешённый промис clipboard-API.
            bool clipProof = Str(report.gradCopy, "proof") switch
            {
                "host" => Clip.Err.Length == 0 && Clip.Text == (Str(report.gradCopy, "out") ?? "") && Clip.Text.Length > 0,
                "execCommand" => Truthy(report.gradCopy, "copied"),
                "clipboard" => Truthy(report.gradClip, "ok"),
                _ => false,
            };
            if (!clipProof) bad.Add("копирование не подтверждено: " + Snip(report.gradCopy) + " / " + Snip(report.gradClip) + " / err=" + Clip.Err);
            if (!report.hasWizJar) bad.Add("мастер не создал pom.xml");
            if (Str(errState, "status") != "fail") bad.Add("сборка с битым классом не упала: " + Snip(errState));
            if (Num(errState, "count") < 1) bad.Add("ошибки компиляции не попали в проблемы");
            if (!errFile.EndsWith("Broken.java", StringComparison.OrdinalIgnoreCase))
                bad.Add("первая проблема не про битый файл: " + errFile);
            if (!string.Equals(Str(after, "open"), brokenRel, StringComparison.OrdinalIgnoreCase))
                bad.Add("переход не открыл битый файл: " + Snip(after) + " (ждали " + brokenRel + ")");
            if (!string.Equals(Str(after, "crumb"), brokenRel, StringComparison.OrdinalIgnoreCase))
                bad.Add("хлеб не показал открытый файл: " + Str(after, "crumb"));
            if (!(report.caretAfterOpen ?? "").StartsWith("Стр 1", StringComparison.Ordinal))
                bad.Add("счётчик строк после открытия файла врёт: " + report.caretAfterOpen);
            string wantCaret = "Стр " + (Num(errState, "line") > 0 ? (int)Num(errState, "line") : 1);
            if (!(report.caretAfterGoto ?? "").StartsWith(wantCaret, StringComparison.Ordinal))
                bad.Add("счётчик строк после перехода на ошибку врёт: " + report.caretAfterGoto + " (ждали " + wantCaret + ")");
            if (!Truthy(report.layout, "left")) bad.Add("эксплорер не у левого края: " + Snip(report.layout));
            if (report.updateLive != null)
            {
                if (Str(report.updateLive, "state") != "ready")
                    bad.Add("загрузка через страницу не дошла до ready: " + Snip(report.updateLive));
                if (!Truthy(report.updateLive, "shaOk")) bad.Add("загрузка через страницу: SHA-256 не сверена");
                if (Num(report.updateLive, "events") < 2)
                    bad.Add("загрузка через страницу: событий прогресса меньше двух: " + Num(report.updateLive, "events"));
            }
            if (Truthy(report.updateUi, "hidden")) bad.Add("чип обновлений скрыт при состоянии available: " + Snip(report.updateUi));
            if (!(Str(report.updateUi, "text") ?? "").Contains("доступно", StringComparison.Ordinal))
                bad.Add("чип не показывает «доступно»: " + Str(report.updateUi, "text"));
            report.uiProblems = bad;
            report.ok = report.ok && bad.Count == 0;
            Log.Write("снимки (" + report.shots.Count + "): " + string.Join(" · ", report.shots));
            Log.Write("ошибки сборки: " + Snip(report.projErr) + " · после перехода: " + Snip(after));
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct WinRect { public int Left, Top, Right, Bottom; }

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hwnd, out WinRect r);

        [DllImport("user32.dll")]
        private static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, uint flags);

        /// <summary>
        /// PrintWindow с флагом 2 (PW_RENDERFULLCONTENT) забирает и содержимое WebView2 —
        /// BitBlt по окну дал бы белый прямоугольник. Окно может быть уведено за край экрана.
        /// </summary>
        private static bool Capture(Form form, string file)
        {
            try
            {
                if (form == null || !GetWindowRect(form.Handle, out var r)) return false;
                int w = r.Right - r.Left, h = r.Bottom - r.Top;
                if (w < 80 || h < 80) return false;
                using var bmp = new System.Drawing.Bitmap(w, h);
                using (var g = System.Drawing.Graphics.FromImage(bmp))
                {
                    IntPtr hdc = g.GetHdc();
                    try { PrintWindow(form.Handle, hdc, 2); }
                    finally { g.ReleaseHdc(hdc); }
                }
                bmp.Save(file, System.Drawing.Imaging.ImageFormat.Png);
                return true;
            }
            catch (Exception ex) { Log.Write("снимок упал: " + ex.Message); return false; }
        }

        public static async Task<object> Eval(CoreWebView2 core, string js)
        {
            string raw = await core.ExecuteScriptAsync("(function(){try{return (" + js + ")}catch(e){return {__err:String(e)}}})()");
            try
            {
                using var doc = JsonDocument.Parse(raw);
                return Clone(doc.RootElement);
            }
            catch { return raw; }
        }

        private static object Clone(JsonElement e)
        {
            using var buf = new MemoryStream();
            using (var w = new Utf8JsonWriter(buf)) e.WriteTo(w);
            return JsonSerializer.Deserialize<object>(buf.ToArray());
        }
    }
}
