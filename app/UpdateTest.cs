/*
 * Живая проверка канала обновлений: Ruin-DE.exe --update-check / --update / --update-apply.
 *
 * Окно не нужно — вся логика в оболочке, поэтому отчёт пишется сразу после шагов.
 * Канал перебивается --api (свой сервер) или --repo (чужие релизы на GitHub),
 * иначе проверка зависела бы от того, опубликован ли релиз.
 *
 *   --update-check   только манифест и сравнение версий
 *   --update         плюс скачивание asset в папку update
 *   --update-apply   плюс реальная подмена файлов и перезапуск (для теста в копии папки)
 *   --expect <state> каким должно быть итоговое состояние: available | latest | ready | error
 *   --out <файл>     куда лечь отчёту (по умолчанию %TEMP%\ruin-de-update.json)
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
            public List<string> bad { get; set; } = new();
        }

        internal static int Run(Options opt)
        {
            var sw = Stopwatch.StartNew();
            if (!string.IsNullOrEmpty(opt.DataDir)) UserState.Dir = opt.DataDir;
            try { Directory.CreateDirectory(UserState.Dir); } catch { }

            var rep = new Report
            {
                ok = true,
                current = Host.Version,
                exe = Updater.ExePath,
                appDir = Updater.AppDir,
                api = Updater.ApiFor(opt.UpdateRepo),
                apply = opt.UpdateApply,
                expect = opt.Expect ?? "",
                kind = opt.UpdateCheckOnly ? "check" : (opt.UpdateApply ? "apply" : "download"),
            };
            int events = 0;

            try
            {
                Updater.CheckAsync(opt.UpdateRepo).GetAwaiter().GetResult();
                rep.state = Updater.State;
                rep.error = Updater.Error;
                rep.tag = Updater.Last?.tag ?? "";
                rep.asset = Updater.Last?.asset ?? "";
                rep.size = Updater.Last?.size ?? 0;
                rep.hasUpdate = rep.state == "available";

                if (rep.state == "available" && !opt.UpdateCheckOnly)
                {
                    Updater.DownloadAsync(_ => { events++; return Task.CompletedTask; }, opt.UpdateRepo)
                        .GetAwaiter().GetResult();
                    rep.state = Updater.State;
                    rep.error = Updater.Error;
                    rep.shaOk = Updater.ShaOk;
                    rep.staged = Updater.Staged;
                    rep.stagedExe = Updater.StagedExe;
                    rep.got = Updater.Got;
                    rep.total = Updater.Last?.size ?? 0;
                    rep.progressEvents = events;
                }

                if (rep.state == "ready" && opt.UpdateApply)
                {
                    Updater.ApplyAsync(Updater.ApplyArgs).GetAwaiter().GetResult();
                    rep.state = Updater.State;
                    rep.error = Updater.Error;
                    rep.scriptWritten = File.Exists(Path.Combine(Updater.UpdateDir, "apply.cmd"));
                }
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

            Log.Write($"update test: ok={rep.ok} state={rep.state} tag={rep.tag} sha={rep.shaOk} events={rep.progressEvents} bad=[{string.Join(", ", rep.bad)}]");

            // apply уводит процесс сам: подменщик ждёт, пока система отпустит exe.
            if (opt.UpdateApply && rep.state == "applied")
            {
                Environment.Exit(rep.ok ? 0 : 1);
            }
            return rep.ok ? 0 : 1;
        }

        /// <summary>Ожидания теста: что состояние, что файлы и что контрольная сумма сошлись.</summary>
        private static void Check(Report rep)
        {
            var bad = rep.bad;
            if (!string.IsNullOrEmpty(rep.expect) && rep.state != rep.expect)
                bad.Add($"состояние {rep.state}, ждали {rep.expect}" + (string.IsNullOrEmpty(rep.error) ? "" : " · " + rep.error));
            if (rep.kind == "check")
            {
                if (rep.expect == "available" && string.IsNullOrEmpty(rep.tag)) bad.Add("манифест без тега");
                if (rep.expect == "available" && rep.size <= 0) bad.Add("в манифесте нет размера asset");
            }
            if (rep.kind == "download" || rep.kind == "apply")
            {
                if (rep.state == "ready")
                {
                    if (!rep.shaOk) bad.Add("SHA-256 не совпала с digest из манифеста");
                    if (string.IsNullOrEmpty(rep.stagedExe) || !File.Exists(rep.stagedExe))
                        bad.Add("скачанный файл не на месте: " + (rep.stagedExe ?? ""));
                    if (rep.progressEvents < 2) bad.Add("страница получила меньше двух событий прогресса: " + rep.progressEvents);
                    if (rep.got <= 0) bad.Add("не видно, сколько байт пришло");
                }
                else if (rep.expect != "error" && rep.expect != "available" && rep.expect != "latest")
                {
                    bad.Add("загрузка не дошла до ready: " + rep.state + " · " + rep.error);
                }
            }
            if (rep.kind == "apply" && rep.state == "applied" && !rep.scriptWritten)
                bad.Add("не записан apply.cmd");
            rep.ok = bad.Count == 0;
        }
    }
}
