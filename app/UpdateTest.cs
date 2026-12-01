/*
 * Живая проверка канала обновлений: Ruin-DE.exe --update-check / --update / --update-apply.
 *
 * Окно не нужно — вся логика в оболочке, поэтому отчёт пишется сразу после шагов.
 * Канал перебивается --api (свой сервер) или --repo (чужие релизы на GitHub),
 * иначе проверка зависела бы от того, опубликован ли релиз.
 *
 *   --update-check            только список релизов и сравнение версий
 *   --update                  плюс скачивание asset в папку update
 *   --update-apply            плюс реальная подмена файлов и перезапуск (для теста в копии папки)
 *   --update-rollback         плюс реальная подмена обратно на Ruin-DE.exe.old
 *   --update-pending          прочитать только метку подмены (окно для неё не нужно)
 *   --update-pick <тег>       выбрать версию из списка вручную, потом качать
 *   --update-beta             prerelease considered: считать бету доступным обновлением
 *   --maxage <часов>          сколько часов кэш манифеста считается свежим (0 — всегда в сеть)
 *   --expect <state>          каким должно быть итоговое состояние: available | latest | ready | error | applied
 *   --out <файл>              куда лечь отчёту (по умолчанию %TEMP%\ruin-de-update.json)
 *
 * Выход 0 — значит ожидания сошлись, 1 — нет.
 */

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;

namespace RuinDE
{
    internal static class UpdateTest
    {
        internal sealed class Report
        {
            public bool ok { get; set; }
            public string current { get; set; }
            public string exe { get; set; }
            public string appDir { get; set; }
            public string api { get; set; }
            public bool apply { get; set; }
            public string expect { get; set; }
            public string state { get; set; }
            public string tag { get; set; }
            public string asset { get; set; }
            public string kind { get; set; }
            /// <summary>Из снимка: exe | zip | tar — то, что реально лежит в релизе.</summary>
            public string assetKind { get; set; }
            public long size { get; set; }
            public bool hasUpdate { get; set; }
            public bool shaOk { get; set; }
            public string staged { get; set; }
            public string stagedExe { get; set; }
            public long got { get; set; }
            public long total { get; set; }
            public int progressEvents { get; set; }
            public bool scriptWritten { get; set; }
            public string error { get; set; }
            public long ms { get; set; }

            // Новое в канале: история релизов, честная сверка, докачка, кэш и откат.
            public int releases { get; set; }
            public List<string> tags { get; set; } = new();
            public bool hasBeta { get; set; }
            public string pick { get; set; }
            public string choice { get; set; }
            public bool shaChecked { get; set; }
            public string shaMode { get; set; }
            public string localSha { get; set; }
            public string stagedVersion { get; set; }
            public long resumed { get; set; }
            public int attempts { get; set; }
            public string note { get; set; }
            public bool fromCache { get; set; }
            public bool cached { get; set; }
            public string etag { get; set; }
            public bool rollbackAvailable { get; set; }
            public string rollbackVersion { get; set; }
            public string pending { get; set; }
            // --update-pending: что написано в метке, прочитана ли она и стала ли одноразовой.
            public string pendingFrom { get; set; }
            public string pendingTo { get; set; }
            public bool pendingSwapped { get; set; }
            public bool pendingFile { get; set; }
            public List<string> bad { get; set; } = new();
        }

        internal static int Run(Options opt)
        {
            var sw = Stopwatch.StartNew();
            if (!string.IsNullOrEmpty(opt.DataDir)) UserState.Dir = opt.DataDir;
            try { Directory.CreateDirectory(UserState.Dir); } catch { }

            string mode = opt.UpdateRollback ? "rollback"
                : opt.UpdatePending ? "pending"
                : !string.IsNullOrEmpty(opt.UpdatePick) ? "pick"
                : opt.UpdateApply ? "apply" : opt.UpdateCheckOnly ? "check" : "download";
            var rep = new Report
            {
                ok = true,
                current = Host.Version,
                exe = Updater.ExePath,
                appDir = Updater.AppDir,
                api = Updater.ApiFor(opt.UpdateRepo),
                apply = opt.UpdateApply || opt.UpdateRollback,
                expect = opt.Expect ?? "",
                kind = mode,
                pick = opt.UpdatePick ?? "",
            };
            int events = 0;

            try
            {
                if (opt.UpdateRollback)
                {
                    // Откат сети не требует: он работает с тем, что уже лежит рядом с exe.
                    Updater.RollbackAsync(Updater.ApplyArgs).GetAwaiter().GetResult();
                    rep.state = Updater.State;
                    rep.error = Updater.Error;
                    rep.scriptWritten = File.Exists(Path.Combine(Updater.UpdateDir, "rollback.cmd"));
                    rep.note = Field("note");
                }
                else if (opt.UpdatePending)
                {
                    // Приветствие «обновлено с X на Y» рождается из метки, а метку читает
                    // страница. Страницы в этом режиме нет, поэтому проверяем ровно то, что
                    // она получила бы: содержимое и то, что метка больше не повторяется.
                    object p = Updater.Pending();
                    try
                    {
                        using var d = JsonDocument.Parse(JsonSerializer.Serialize(p));
                        var r = d.RootElement;
                        rep.state = Truth(r, "found") ? "pending" : "nopending";
                        rep.pendingFrom = Text(r, "from");
                        rep.pendingTo = Text(r, "to");
                        rep.pendingSwapped = Truth(r, "swapped");
                        rep.error = Text(r, "error");
                        rep.tag = rep.pendingTo;
                        if (r.TryGetProperty("rollback", out var rb) && rb.ValueKind == JsonValueKind.Object)
                            rep.rollbackAvailable = Truth(rb, "available");
                    }
                    catch (Exception ex) { rep.state = "error"; rep.error = ex.Message; }
                    rep.pendingFile = File.Exists(Path.Combine(Updater.UpdateDir, "pending.json"));
                }
                else
                {
                    Updater.CheckAsync(opt.UpdateRepo, opt.UpdateBeta, opt.UpdateMaxAge).GetAwaiter().GetResult();
                    Capture(rep, opt);
                    rep.error = Updater.Error;

                    if (!string.IsNullOrEmpty(opt.UpdatePick) && rep.state != "error")
                    {
                        Updater.Pick(opt.UpdatePick, opt.UpdateRepo);
                        Capture(rep, opt);
                        rep.error = Updater.Error;
                    }

                    if ((rep.state == "available" || rep.state == "ready") && !opt.UpdateCheckOnly)
                    {
                        Updater.DownloadAsync(_ => { events++; return Task.CompletedTask; }, opt.UpdateRepo)
                            .GetAwaiter().GetResult();
                        rep.state = Updater.State;
                        rep.error = Updater.Error;
                        rep.shaOk = Updater.ShaOk;
                        rep.shaChecked = Updater.ShaChecked;
                        rep.shaMode = Updater.ShaMode;
                        rep.staged = Updater.Staged;
                        rep.stagedExe = Updater.StagedExe;
                        rep.got = Updater.Got;
                        rep.resumed = Updater.ResumedFrom;
                        rep.attempts = Updater.AttemptsDone;
                        rep.total = Updater.Last?.size ?? 0;
                        rep.progressEvents = events;
                        rep.localSha = Field("localSha");
                        rep.stagedVersion = Field("stagedVersion");
                        rep.note = Field("note");
                    }

                    if (rep.state == "ready" && opt.UpdateApply)
                    {
                        Updater.ApplyAsync(Updater.ApplyArgs).GetAwaiter().GetResult();
                        rep.state = Updater.State;
                        rep.error = Updater.Error;
                        rep.scriptWritten = File.Exists(Path.Combine(Updater.UpdateDir, "apply.cmd"));
                    }
                }
                // В режиме метки снимок не берём: он перезаписал бы state полями проверки,
                // которой в этом режиме сознательно не было.
                if (!opt.UpdatePending) Capture(rep, opt);
            }
            catch (Exception ex)
            {
                rep.state = "crash";
                rep.error = ex.Message;
                Log.Write("update test: " + ex);
            }

            Check(rep);
            rep.ms = sw.ElapsedMilliseconds;

            string outPath = string.IsNullOrEmpty(opt.Out)
                ? Path.Combine(Path.GetTempPath(), "ruin-de-update.json")
                : opt.Out;
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(outPath));
                File.WriteAllText(outPath,
                    JsonSerializer.Serialize(rep, new JsonSerializerOptions { WriteIndented = true }),
                    new UTF8Encoding(false));
            }
            catch (Exception ex) { Log.Write("update test: отчёт не записан — " + ex.Message); }

            Log.Write($"update test: ok={rep.ok} mode={rep.kind} state={rep.state} tag={rep.tag} " +
                $"sha={rep.shaMode}/{rep.shaOk} resumed={rep.resumed} попыток={rep.attempts} events={rep.progressEvents} " +
                $"bad=[{string.Join(", ", rep.bad)}]");

            // apply и rollback уводят процесс сами: подменщик ждёт, пока система отпустит exe.
            if ((opt.UpdateApply || opt.UpdateRollback) && rep.state == "applied")
            {
                Environment.Exit(rep.ok ? 0 : 1);
            }
            return rep.ok ? 0 : 1;
        }

        /// <summary>Список релизов, кэш и откат живут только в снимке — берём их оттуда же, откуда и страница.</summary>
        private static void Capture(Report rep, Options opt)
        {
            try
            {
                using var doc = JsonDocument.Parse(JsonSerializer.Serialize(Updater.Status(opt.UpdateRepo)));
                var r = doc.RootElement;
                rep.state = Text(r, "state");
                rep.tag = Text(r, "tag");
                rep.asset = Text(r, "asset");
                rep.assetKind = Text(r, "kind");
                rep.size = (long)Num(r, "size");
                rep.hasUpdate = Truth(r, "hasUpdate");
                rep.hasBeta = Truth(r, "hasBeta");
                rep.choice = Text(r, "choice");
                rep.shaMode = Text(r, "shaMode");
                rep.shaChecked = Truth(r, "shaChecked");
                rep.localSha = Text(r, "localSha");
                rep.stagedVersion = Text(r, "stagedVersion");
                rep.etag = Text(r, "etag");
                rep.note = Text(r, "note");
                rep.fromCache = Truth(r, "fromCache");
                rep.cached = File.Exists(Path.Combine(Updater.UpdateDir, "check.json"));
                rep.attempts = (int)Num(r, "attempts");
                rep.resumed = (long)Num(r, "resumed");
                if (r.TryGetProperty("releases", out var list) && list.ValueKind == JsonValueKind.Array)
                {
                    rep.releases = 0;
                    rep.tags = new();
                    foreach (var e in list.EnumerateArray())
                    {
                        rep.releases++;
                        rep.tags.Add(Text(e, "tag"));
                    }
                }
                if (r.TryGetProperty("rollback", out var rb) && rb.ValueKind == JsonValueKind.Object)
                {
                    rep.rollbackAvailable = Truth(rb, "available");
                    rep.rollbackVersion = Text(rb, "version");
                }
            }
            catch (Exception ex) { Log.Write("update test: снимок не разобран — " + ex.Message); }
        }

        private static string Field(string key)
        {
            try
            {
                using var doc = JsonDocument.Parse(JsonSerializer.Serialize(Updater.Status("")));
                return doc.RootElement.TryGetProperty(key, out var v)
                    ? v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : v.ToString() : "";
            }
            catch { return ""; }
        }

        private static string Text(JsonElement e, string key)
        {
            try { return e.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : ""; }
            catch { return ""; }
        }

        private static bool Truth(JsonElement e, string key)
        {
            try { return e.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.True; }
            catch { return false; }
        }

        private static double Num(JsonElement e, string key)
        {
            try { return e.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : 0; }
            catch { return 0; }
        }

        /// <summary>Ожидания теста: что состояние, что файлы и что контрольная сумма сошлись.</summary>
        private static void Check(Report rep)
        {
            var bad = rep.bad;
            if (!string.IsNullOrEmpty(rep.expect) && rep.state != rep.expect)
                bad.Add($"состояние {rep.state}, ждали {rep.expect}" + (string.IsNullOrEmpty(rep.error) ? "" : " · " + rep.error));

            // Список вместо «latest»: историю видно всегда, кроме случая, когда сети нет вовсе.
            if (rep.kind != "pending" && rep.state != "error" && rep.releases < 1)
                bad.Add("в снимке нет ни одного релиза");

            if (rep.kind == "pending")
            {
                if (rep.state == "pending")
                {
                    if (string.IsNullOrEmpty(rep.pendingTo)) bad.Add("в метке нет целевой версии");
                    if (rep.pendingFile) bad.Add("метка не одноразовая — pending.json остался");
                }
                else if (rep.expect == "pending")
                    bad.Add("метки подмены нет: " + rep.state + (string.IsNullOrEmpty(rep.error) ? "" : " · " + rep.error));
            }

            if (rep.kind == "check" || rep.kind == "pick")
            {
                if (rep.expect == "available" && string.IsNullOrEmpty(rep.tag)) bad.Add("манифест без тега");
                if (rep.expect == "available" && rep.size <= 0) bad.Add("в манифесте нет размера asset");
            }
            if (rep.kind == "pick" && !string.IsNullOrEmpty(rep.pick))
            {
                if (rep.choice != rep.pick) bad.Add("выбор версии не применился: стоит выбор " + rep.choice + ", ждали " + rep.pick);
                if (rep.tag != rep.pick) bad.Add("после выбора тег не тот: " + rep.tag + " против " + rep.pick);
            }
            if (rep.kind == "download" || rep.kind == "apply" || rep.kind == "pick")
            {
                if (rep.state == "ready")
                {
                    if (rep.shaChecked && !rep.shaOk) bad.Add("сверка делалась и не совпала: " + rep.shaMode);
                    if (!rep.shaChecked && rep.shaMode != "none") bad.Add("сверка не помечена как сделанная: " + rep.shaMode);
                    if (string.IsNullOrEmpty(rep.localSha) || rep.localSha.Length != 64)
                        bad.Add("локальная SHA-256 не посчитана: " + rep.localSha);
                    if (string.IsNullOrEmpty(rep.stagedExe) || !File.Exists(rep.stagedExe))
                        bad.Add("скачанный файл не на месте: " + (rep.stagedExe ?? ""));
                    if (rep.progressEvents < 2) bad.Add("страница получила меньше двух событий прогресса: " + rep.progressEvents);
                    if (rep.got <= 0) bad.Add("не видно, сколько байт пришло");
                    if (rep.attempts < 1) bad.Add("не видно числа попыток: " + rep.attempts);
                }
                else if (rep.expect != "error" && rep.expect != "available" && rep.expect != "latest")
                {
                    bad.Add("загрузка не дошла до ready: " + rep.state + " · " + rep.error);
                }
            }
            if (rep.kind == "apply" && rep.state == "applied" && !rep.scriptWritten)
                bad.Add("не записан apply.cmd");
            if (rep.kind == "rollback")
            {
                if (rep.state == "error" && rep.expect != "error")
                    bad.Add("откат не запустился: " + rep.error);
                if (rep.state == "applied" && !rep.scriptWritten) bad.Add("не записан rollback.cmd");
            }
            rep.ok = bad.Count == 0;
        }
    }
}
