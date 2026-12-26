#ifndef ReleaseRoot
  #error "Please use tools/windows.ps1 to build this installer."
#endif
[Setup]
AppId={{5AD1EE2E-B06B-4705-9D2D-B1996016EE5A}
AppName=知隙 MindGap
AppVersion={#AppVersion}
AppVerName=知隙 MindGap {#AppVersion}
AppPublisher=MindGap
VersionInfoVersion={#AppVersion}.0
VersionInfoDescription=知隙 · 课堂与复习
DefaultDirName={localappdata}\Programs\MindGap
DefaultGroupName=知隙 MindGap
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=
WizardStyle=modern dynamic
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
SetupIconFile=MindGap.ico
UninstallDisplayIcon={app}\MindGap.exe
Uninstallable=not IsLocalCheck
SetupLogging=no
Compression=lzma2/fast
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
AppMutex=Local\MindGap.Study.0.Local
OutputBaseFilename=MindGap-Windows-x64-{#AppVersion}-Setup
OutputDir={#PackageRoot}
DisableWelcomePage=no
UsePreviousAppDir=yes
[Languages]
Name: "zhcn"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"
[Messages]
WelcomeLabel2=将安装 [name/ver]，仅供当前 Windows 用户使用。%n%n需要 Microsoft Edge WebView2 运行时。课件、笔记和录音将存储在本机，升级和卸载应用程序时不会主动移除学习资料。
[Tasks]
Name: "desktopicon"; Description: "创建桌面快捷方式"; GroupDescription: "快捷方式："; Flags: unchecked
[Files]
Source: "{#ReleaseRoot}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{userprograms}\知隙 MindGap"; Filename: "{app}\MindGap.exe"; WorkingDir: "{app}"; Check: not IsLocalCheck
Name: "{userdesktop}\知隙 MindGap"; Filename: "{app}\MindGap.exe"; WorkingDir: "{app}"; Tasks: desktopicon; Check: not IsLocalCheck
[Run]
Filename: "{app}\MindGap.exe"; Description: "打开知隙"; Flags: postinstall nowait skipifsilent
[Code]
function IsLocalCheck: Boolean;
begin
  Result := WizardSilent and (ExpandConstant('{param:LOCALCHECK|0}') = '1');
end;
