; 米塔驾驶舱 (Mita Cockpit) - Standard Inno Setup Installer Script
; User-space install (PrivilegesRequired=lowest), standard non-solid LZMA2 for clean AV compatibility.

#ifndef MyAppVersion
  #define MyAppVersion "3.2.3"
#endif

#ifndef SourceBundleDir
  #define SourceBundleDir "..\dist\portable-stage"
#endif

#ifndef OutputReleaseDir
  #define OutputReleaseDir "..\dist\release"
#endif

#define MyAppName "米塔驾驶舱"
#define MyAppPublisher "米塔驾驶舱 (compare.mitaaita.com)"
#define MyAppURL "https://compare.mitaaita.com/"
#define MyAppExeName "米塔驾驶舱.exe"

[Setup]
AppId={{6B9C3E14-9A2D-4C81-B5E7-31F8A240C719}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} v{#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL=https://github.com/kokilathotamahadeva-tech/mita-cockpit
AppUpdatesURL=https://github.com/kokilathotamahadeva-tech/mita-cockpit/releases/latest
DefaultDirName={localappdata}\Programs\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir={#OutputReleaseDir}
OutputBaseFilename=Mita-Cockpit-Setup-v{#MyAppVersion}
SetupIconFile=..\launcher\cockpit.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName} (v{#MyAppVersion})
Compression=lzma2/normal
SolidCompression=no
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
AppMutex=Local\MitaCockpit_DesktopMutex_v1
CloseApplications=yes
RestartApplications=no
VersionInfoVersion=3.2.3.0
VersionInfoCompany={#MyAppPublisher}
VersionInfoDescription={#MyAppName} 安装程序
VersionInfoProductName={#MyAppName}
VersionInfoProductVersion=3.2.3.0
VersionInfoProductTextVersion={#MyAppVersion}

[Languages]
Name: "chinesesimplified"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"

[Messages]
SetupAppTitle=米塔驾驶舱 安装向导
SetupWindowTitle=米塔驾驶舱 v{#MyAppVersion} 安装向导
WelcomeLabel1=欢迎安装「米塔驾驶舱」
WelcomeLabel2=本向导将在您的电脑上安装「米塔驾驶舱」v{#MyAppVersion}。%n%n• 本机同模型多账号独立目录 AES-256-GCM 加密封装与一键切换%n• 默认浏览器隐私模式登录，多账号防串号，隐私数据绝不上传%n• 官方模型对比站：https://compare.mitaaita.com/%n%n覆盖升级时将完整保留您的本地加密账号库（mita-cockpit\data 目录）。
FinishedHeadingLabel=「米塔驾驶舱」安装完成
FinishedLabel=「米塔驾驶舱」已成功安装到您的电脑。双击桌面图标即可随时启动。

[Tasks]
Name: "desktopicon"; Description: "创建桌面快捷方式（推荐）"; GroupDescription: "附加任务："

[Files]
; Standard copy — never touches or deletes existing {app}\mita-cockpit\data\
Source: "{#SourceBundleDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; Comment: "米塔驾驶舱 · 本地同模型多账号切换台"
Name: "{autoprograms}\{#MyAppName}\卸载 {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; Tasks: desktopicon; Comment: "米塔驾驶舱 · 本地同模型多账号切换台"

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "立即启动「米塔驾驶舱」"; WorkingDir: "{app}"; Flags: nowait postinstall skipifsilent
