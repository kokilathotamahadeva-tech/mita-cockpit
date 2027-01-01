using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

internal static class DesktopBridge {
    const string Family = "OpenAI.Codex_2p2nqsd0c76g0";
    const string App = Family + "!App";
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
    static extern int GetApplicationUserModelId(IntPtr process, ref uint length, StringBuilder name);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
    static extern int GetPackagesByPackageFamily(string family, ref uint count, IntPtr names, ref uint length, IntPtr buffer);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string className, string title);
    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr window, out int pid);
    static IntPtr TrayHost(int pid) {
        foreach (string name in new[] { "OwlElectron_NotifyIconHostWindow", "Electron_NotifyIconHostWindow" }) {
            IntPtr host = IntPtr.Zero;
            while ((host = FindWindowEx(IntPtr.Zero, host, name, null)) != IntPtr.Zero) {
                int owner;
                GetWindowThreadProcessId(host, out owner);
                if (owner == pid) return host;
            }
        }
        return IntPtr.Zero;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct UniqueProcess {
        public int pid;
        public System.Runtime.InteropServices.ComTypes.FILETIME started;
    }
    [DllImport("rstrtmgr.dll", CharSet=CharSet.Unicode)]
    static extern int RmStartSession(out uint handle, uint flags, StringBuilder key);
    [DllImport("rstrtmgr.dll")]
    static extern int RmRegisterResources(uint handle, uint files, IntPtr names,
        uint count, [In] UniqueProcess[] apps, uint services, IntPtr serviceNames);
    [DllImport("rstrtmgr.dll")]
    static extern int RmShutdown(uint handle, uint flags, IntPtr callback);
    [DllImport("rstrtmgr.dll")]
    static extern int RmEndSession(uint handle);

    static bool RequestExit(Process app) {
        if (app.HasExited) return true;
        long stamp = app.StartTime.ToFileTimeUtc();
        var target = new UniqueProcess { pid = app.Id };
        target.started.dwLowDateTime = unchecked((int)stamp);
        target.started.dwHighDateTime = (int)(stamp >> 32);
        uint handle;
        if (RmStartSession(out handle, 0, new StringBuilder(33)) != 0) return false;
        try {
            // Register just this PID and creation time. Never force an unresponsive app to quit.
            if (RmRegisterResources(handle, 0, IntPtr.Zero, 1, new[] { target }, 0, IntPtr.Zero) != 0)
                return false;
            return app.HasExited || RmShutdown(handle, 0, IntPtr.Zero) == 0 || app.HasExited;
        } finally { RmEndSession(handle); }
    }

    static bool Matches(Process p, int session) {
        if (!(p.ProcessName.Equals("ChatGPT", StringComparison.OrdinalIgnoreCase)
            || p.ProcessName.Equals("Codex", StringComparison.OrdinalIgnoreCase)) || p.SessionId != session) return false;
        uint len = 256;
        var id = new StringBuilder((int)len);
        if (GetApplicationUserModelId(p.Handle, ref len, id) != 0 || id.ToString() != App) return false;
        string exe = p.MainModule.FileName;
        return exe.EndsWith(@"\app\ChatGPT.exe", StringComparison.OrdinalIgnoreCase)
            || exe.EndsWith(@"\app\Codex.exe", StringComparison.OrdinalIgnoreCase);
    }
    static int Run(string[] args) {
        if (args.Length != 1) return 1;
        uint count = 0, length = 0;
        if (GetPackagesByPackageFamily(Family, ref count, IntPtr.Zero, ref length, IntPtr.Zero) != 122 || count == 0) {
            Console.Write("missing"); return 0;
        }
        if (args[0] == "start") {
            Process.Start(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"),
                @"shell:AppsFolder\" + App);
            return 0;
        }
        if (args[0] != "status" && args[0] != "close" && args[0] != "quit") return 1;
        int session = Process.GetCurrentProcess().SessionId;
        string state = "stopped";
        foreach (Process p in Process.GetProcesses()) using (p) {
            try {
                if (!Matches(p, session)) continue;
                if (state == "stopped") state = "running";
                if (args[0] == "quit") {
                    IntPtr host = TrayHost(p.Id);
                    if (host == IntPtr.Zero) continue;
                    if (!RequestExit(p)) return 3;
                    Console.Write("running");
                    return 0;
                }
                if (p.MainWindowHandle != IntPtr.Zero) {
                    state = "window";
                    if (args[0] == "close") p.CloseMainWindow();
                }
            } catch (InvalidOperationException) { /* process exited */ }
        }
        Console.Write(state);
        return 0;
    }
    static int Main(string[] args) {
        try { return Run(args); } catch { return 2; }
    }
}
