using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: AssemblyTitle("米塔驾驶舱")]
[assembly: AssemblyDescription("米塔驾驶舱 — 本机同模型多账号安全管理与一键切换桌面工具")]
[assembly: AssemblyCompany("米塔驾驶舱 (compare.mitaaita.com)")]
[assembly: AssemblyProduct("米塔驾驶舱")]
[assembly: AssemblyCopyright("Copyright (c) 2026 Mita Cockpit (MIT License)")]
[assembly: AssemblyConfiguration("Release")]
[assembly: AssemblyVersion("3.2.3.0")]
[assembly: AssemblyFileVersion("3.2.3.0")]

namespace MitaCockpitApp
{
    static class Program
    {
        private const string MutexName = "Local\\MitaCockpit_DesktopMutex_v1";

        [STAThread]
        static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            string appRoot = ResolveAppRoot(exeDir);
            if (appRoot == null)
            {
                MessageBox.Show(
                    "未找到核心目录 mita-cockpit\\src\\server.mjs。\n请确保 米塔驾驶舱.exe 与 mita-cockpit 文件夹位于同一目录下。",
                    "米塔驾驶舱",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return;
            }

            bool createdNew;
            using (Mutex mutex = new Mutex(true, MutexName, out createdNew))
            {
                if (!createdNew)
                {
                    for (int i = 0; i < 20; i++)
                    {
                        int existingPort = ReadActivePort(appRoot);
                        if (existingPort > 0 && IsServerAlive(existingPort))
                        {
                            OpenAppWindow(appRoot, existingPort, false);
                            return;
                        }
                        Thread.Sleep(250);
                    }
                    return;
                }

                using (CockpitTrayContext ctx = new CockpitTrayContext(appRoot))
                {
                    if (ctx.Start())
                    {
                        Application.Run(ctx);
                    }
                }
            }
        }

        internal static string ResolveAppRoot(string exeDir)
        {
            string c1 = Path.Combine(exeDir, "mita-cockpit");
            if (File.Exists(Path.Combine(c1, "src", "server.mjs"))) return c1;
            if (File.Exists(Path.Combine(exeDir, "src", "server.mjs"))) return exeDir;
            return null;
        }

        internal static int ReadActivePort(string appRoot)
        {
            try
            {
                string portFile = Path.Combine(appRoot, "data", "active-port.txt");
                if (File.Exists(portFile))
                {
                    int p;
                    if (int.TryParse(File.ReadAllText(portFile).Trim(), out p) && p > 0) return p;
                }
            }
            catch { }
            return 18950;
        }

        internal static bool IsServerAlive(int port)
        {
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/health");
                req.Proxy = null;
                req.Method = "GET";
                req.Timeout = 1000;
                req.ReadWriteTimeout = 1000;
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    return resp.StatusCode == HttpStatusCode.OK;
                }
            }
            catch { return false; }
        }

        internal static string HttpRequest(string url, string method, string jsonBody)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.Proxy = null;
            req.Method = method;
            req.Timeout = 2500;
            req.ReadWriteTimeout = 2500;
            if (jsonBody != null)
            {
                byte[] bytes = Encoding.UTF8.GetBytes(jsonBody);
                req.ContentType = "application/json; charset=utf-8";
                req.ContentLength = bytes.Length;
                using (Stream s = req.GetRequestStream()) s.Write(bytes, 0, bytes.Length);
            }
            else if (method == "POST")
            {
                req.ContentLength = 0;
            }
            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
            using (StreamReader sr = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            {
                return sr.ReadToEnd();
            }
        }

        internal static string DetectSystemProxy(string targetUrl)
        {
            try
            {
                IWebProxy sysProxy = WebRequest.GetSystemWebProxy();
                if (sysProxy == null) return "";
                Uri target = new Uri(targetUrl);
                if (sysProxy.IsBypassed(target)) return "";
                Uri proxyUri = sysProxy.GetProxy(target);
                if (proxyUri == null || proxyUri.Equals(target)) return "";
                return proxyUri.ToString().TrimEnd('/');
            }
            catch { return ""; }
        }

        internal static string WriteSystemProxyFile(string appRoot, string lastKnown)
        {
            string current = DetectSystemProxy("https://chatgpt.com/backend-api/wham/usage");
            if (current == lastKnown) return lastKnown;
            try
            {
                string dataDir = Path.Combine(appRoot, "data");
                Directory.CreateDirectory(dataDir);
                string filePath = Path.Combine(dataDir, ".system-proxy.txt");
                File.WriteAllText(filePath, current, new UTF8Encoding(false));
            }
            catch { }
            return current;
        }

        internal static string FindNodeExe(string appRoot)
        {
            string parentDir = Path.GetDirectoryName(appRoot) ?? "";
            string[] localCandidates = new string[]
            {
                Path.Combine(appRoot, "runtime", "node.exe"),
                Path.Combine(parentDir, "modeldial-detector", "runtime", "node.exe")
            };
            foreach (string c in localCandidates)
            {
                if (File.Exists(c)) return c;
            }
            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string rawDir in pathEnv.Split(';'))
            {
                string dir = rawDir.Trim().Trim('"');
                if (string.IsNullOrEmpty(dir)) continue;
                try
                {
                    string p = Path.Combine(dir, "node.exe");
                    if (File.Exists(p)) return p;
                }
                catch { }
            }
            foreach (string f in new[] { @"C:\Program Files\nodejs\node.exe", @"C:\Program Files (x86)\nodejs\node.exe" })
            {
                if (File.Exists(f)) return f;
            }
            return null;
        }

        internal static void OpenAppWindow(string appRoot, int port, bool useDefaultBrowser, string switchId = null)
        {
            string url = "http://127.0.0.1:" + port;
            if (!String.IsNullOrEmpty(switchId)) url += "/?switch=" + Uri.EscapeDataString(switchId);
            if (!useDefaultBrowser)
            {
                string[] browsers = new string[]
                {
                    @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                    @"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
                    @"C:\Program Files\Google\Chrome\Application\chrome.exe"
                };
                foreach (string b in browsers)
                {
                    if (File.Exists(b))
                    {
                        string profileDir = Path.Combine(appRoot, "data", "window-profile");
                        try { Directory.CreateDirectory(profileDir); } catch { }
                        ProcessStartInfo psi = new ProcessStartInfo();
                        psi.FileName = b;
                        psi.Arguments = string.Format("--app={0} --window-size=1440,920 --user-data-dir=\"{1}\"", url, profileDir);
                        psi.UseShellExecute = false;
                        Process.Start(psi);
                        return;
                    }
                }
            }
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        }
    }

    class CockpitTrayContext : ApplicationContext
    {
        private readonly string _appRoot;
        private Process _nodeProcess;
        private int _port = 18950;
        private NotifyIcon _trayIcon;
        private ToolStripMenuItem _quickSwitchMenu;
        private System.Windows.Forms.Timer _proxySyncTimer;
        private string _lastSystemProxy = null;
        private bool _exiting = false;

        public CockpitTrayContext(string appRoot) { _appRoot = appRoot; }

        public bool Start()
        {
            if (!EnsureServerRunning()) return false;

            Icon appIcon = null;
            try { appIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            ContextMenuStrip menu = new ContextMenuStrip();
            menu.Items.Add("打开 米塔驾驶舱", null, (s, e) => OpenWindow(false));
            _quickSwitchMenu = new ToolStripMenuItem("⚡ 同模型快捷切号");
            _quickSwitchMenu.DropDownItems.Add("加载中...");
            menu.Items.Add(_quickSwitchMenu);
            menu.Items.Add("在默认浏览器中打开", null, (s, e) => OpenWindow(true));
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("退出 米塔驾驶舱", null, (s, e) => ExitApp());

            menu.Opening += (s, e) => PopulateQuickSwitchMenu();

            _trayIcon = new NotifyIcon();
            _trayIcon.Icon = appIcon ?? SystemIcons.Application;
            _trayIcon.Text = "米塔驾驶舱（右键可一键切号）";
            _trayIcon.ContextMenuStrip = menu;
            _trayIcon.Visible = true;
            _trayIcon.DoubleClick += (s, e) => OpenWindow(false);

            _proxySyncTimer = new System.Windows.Forms.Timer();
            _proxySyncTimer.Interval = 15000;
            _proxySyncTimer.Tick += (s, e) =>
            {
                _lastSystemProxy = Program.WriteSystemProxyFile(_appRoot, _lastSystemProxy);
            };
            _proxySyncTimer.Start();

            OpenWindow(false);
            return true;
        }

        private void PopulateQuickSwitchMenu()
        {
            try
            {
                _quickSwitchMenu.DropDownItems.Clear();
                string raw = Program.HttpRequest("http://127.0.0.1:" + _port + "/api/accounts/tray-summary", "GET", null);
                JavaScriptSerializer js = new JavaScriptSerializer();
                var root = js.DeserializeObject(raw) as Dictionary<string, object>;
                if (root == null || !root.ContainsKey("groups"))
                {
                    _quickSwitchMenu.DropDownItems.Add("暂无账号");
                    return;
                }
                object[] groups = root["groups"] as object[];
                if (groups == null || groups.Length == 0)
                {
                    _quickSwitchMenu.DropDownItems.Add("暂无账号");
                    return;
                }
                foreach (object gObj in groups)
                {
                    var g = gObj as Dictionary<string, object>;
                    if (g == null) continue;
                    string gLabel = g.ContainsKey("label") ? Convert.ToString(g["label"]) : "模型";
                    ToolStripMenuItem gMenu = new ToolStripMenuItem(gLabel);
                    object[] items = g.ContainsKey("items") ? g["items"] as object[] : null;
                    if (items != null)
                    {
                        foreach (object aObj in items)
                        {
                            var a = aObj as Dictionary<string, object>;
                            if (a == null) continue;
                            string accId = Convert.ToString(a["id"]);
                            string accName = Convert.ToString(a["name"]);
                            bool isActive = a.ContainsKey("isActive") && Convert.ToBoolean(a["isActive"]);
                            ToolStripMenuItem aItem = new ToolStripMenuItem((isActive ? "✓ " : "    ") + accName);
                            if (a.ContainsKey("desktopSwitch") && Convert.ToBoolean(a["desktopSwitch"]))
                                aItem.Click += (s, ev) => Program.OpenAppWindow(_appRoot, _port, false, accId);
                            else aItem.Click += (s, ev) => SwitchAccountFromTray(accId, gLabel, accName);
                            gMenu.DropDownItems.Add(aItem);
                        }
                    }
                    _quickSwitchMenu.DropDownItems.Add(gMenu);
                }
            }
            catch
            {
                _quickSwitchMenu.DropDownItems.Clear();
                _quickSwitchMenu.DropDownItems.Add("服务未就绪");
            }
        }

        private void SwitchAccountFromTray(string accountId, string groupLabel, string accountName)
        {
            try
            {
                Program.HttpRequest("http://127.0.0.1:" + _port + "/api/accounts/" + Uri.EscapeDataString(accountId) + "/switch", "POST", "{}");
                if (_trayIcon != null)
                {
                    _trayIcon.ShowBalloonTip(2500, "米塔驾驶舱 · 切号成功", string.Format("[{0}] 当前已切换为：{1}", groupLabel, accountName), ToolTipIcon.Info);
                }
            }
            catch (Exception ex)
            {
                if (_trayIcon != null)
                {
                    _trayIcon.ShowBalloonTip(3000, "米塔驾驶舱 · 切号失败", ex.Message, ToolTipIcon.Warning);
                }
            }
        }

        private bool EnsureServerRunning()
        {
            int savedPort = Program.ReadActivePort(_appRoot);
            if (Program.IsServerAlive(savedPort))
            {
                _port = savedPort;
                return true;
            }

            string nodeExe = Program.FindNodeExe(_appRoot);
            if (string.IsNullOrEmpty(nodeExe))
            {
                MessageBox.Show("未找到 Node.js 运行环境。", "米塔驾驶舱", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return false;
            }

            string dataDir = Path.Combine(_appRoot, "data");
            Directory.CreateDirectory(dataDir);
            _lastSystemProxy = Program.WriteSystemProxyFile(_appRoot, null);
            string portFile = Path.Combine(dataDir, "active-port.txt");
            try { if (File.Exists(portFile)) File.Delete(portFile); } catch { }

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = nodeExe;
            psi.Arguments = "\"" + Path.Combine(_appRoot, "src", "server.mjs") + "\"";
            psi.WorkingDirectory = _appRoot;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            if (!string.IsNullOrEmpty(_lastSystemProxy))
            {
                psi.EnvironmentVariables["MITA_SYSTEM_PROXY"] = _lastSystemProxy;
            }

            _nodeProcess = new Process();
            _nodeProcess.StartInfo = psi;
            string logPath = Path.Combine(dataDir, "cockpit.log");
            string errPath = Path.Combine(dataDir, "cockpit-err.log");
            try { File.WriteAllText(logPath, ""); File.WriteAllText(errPath, ""); } catch { }
            _nodeProcess.OutputDataReceived += (s, e) => { if (!string.IsNullOrEmpty(e.Data)) { try { File.AppendAllText(logPath, e.Data + Environment.NewLine); } catch { } } };
            _nodeProcess.ErrorDataReceived += (s, e) => { if (!string.IsNullOrEmpty(e.Data)) { try { File.AppendAllText(errPath, e.Data + Environment.NewLine); } catch { } } };
            _nodeProcess.Start();
            _nodeProcess.BeginOutputReadLine();
            _nodeProcess.BeginErrorReadLine();

            for (int i = 0; i < 40; i++)
            {
                Thread.Sleep(150);
                if (_nodeProcess.HasExited)
                {
                    string errText = "";
                    try { errText = File.ReadAllText(errPath); } catch { }
                    MessageBox.Show("米塔驾驶舱服务启动失败：\n" + errText, "米塔驾驶舱", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return false;
                }
                if (File.Exists(portFile))
                {
                    int p = Program.ReadActivePort(_appRoot);
                    if (Program.IsServerAlive(p))
                    {
                        _port = p;
                        return true;
                    }
                }
            }
            MessageBox.Show("米塔驾驶舱启动超时，请检查 mita-cockpit\\data\\cockpit-err.log", "米塔驾驶舱", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return false;
        }

        private void OpenWindow(bool useDefaultBrowser)
        {
            if (!Program.IsServerAlive(_port))
            {
                if (!EnsureServerRunning()) return;
            }
            Program.OpenAppWindow(_appRoot, _port, useDefaultBrowser);
        }

        private void StopServerCleanly()
        {
            try
            {
                int p = Program.ReadActivePort(_appRoot);
                if (p > 0) Program.HttpRequest("http://127.0.0.1:" + p + "/api/shutdown", "POST", null);
            }
            catch { }
            try
            {
                if (_nodeProcess != null && !_nodeProcess.HasExited)
                {
                    // Polite exit via /api/shutdown HTTP handler (zero forceful Process termination for clean AV hygiene)
                    if (!_nodeProcess.WaitForExit(3000))
                    {
                        _nodeProcess.CloseMainWindow();
                        _nodeProcess.WaitForExit(1000);
                    }
                }
            }
            catch { }
            finally
            {
                if (_nodeProcess != null) { try { _nodeProcess.Dispose(); } catch { } _nodeProcess = null; }
            }
        }

        private void ExitApp()
        {
            if (_exiting) return;
            _exiting = true;
            if (_proxySyncTimer != null) { _proxySyncTimer.Stop(); _proxySyncTimer.Dispose(); _proxySyncTimer = null; }
            if (_trayIcon != null) { _trayIcon.Visible = false; _trayIcon.Dispose(); }
            StopServerCleanly();
            ExitThread();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                if (_proxySyncTimer != null) { _proxySyncTimer.Stop(); _proxySyncTimer.Dispose(); _proxySyncTimer = null; }
                StopServerCleanly();
                if (_trayIcon != null) { _trayIcon.Visible = false; _trayIcon.Dispose(); }
            }
            base.Dispose(disposing);
        }
    }
}
