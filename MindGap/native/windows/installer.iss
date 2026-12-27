#ifndef ReleaseRoot
  #error "Please use tools/windows.ps1 to build this installer."
#endif
[Setup]
#define ProductId "5AD1EE2E-B06B-4705-9D2D-B1996016EE5A"
AppId={{{#ProductId}}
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
AppMutex=Local\MindGap.Study.0.Local,Local\MindGap.Study.0.Portable
SetupMutex=Local\MindGap.Setup
OutputBaseFilename=Engine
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
Source: "{#PackageRoot}\MindGap.Maintenance.exe"; DestDir: "{app}"; Flags: ignoreversion; Check: not IsLocalCheck
[Icons]
Name: "{userprograms}\知隙 MindGap"; Filename: "{app}\MindGap.exe"; WorkingDir: "{app}"; Check: not IsLocalCheck
Name: "{userdesktop}\知隙 MindGap"; Filename: "{app}\MindGap.exe"; WorkingDir: "{app}"; Tasks: desktopicon; Check: not IsLocalCheck
Name: "{userprograms}\卸载知隙 MindGap"; Filename: "{uninstallexe}"; Parameters: "/MINDGAPUI=1 /VERYSILENT /NORESTART"; WorkingDir: "{localappdata}"; Check: not IsLocalCheck
[Run]
Filename: "{app}\MindGap.exe"; Description: "打开知隙"; Flags: postinstall nowait skipifsilent
[Code]
const
  UninstallKey = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{' + '{#ProductId}' + '}_is1';
var
  LastProgress: Integer;
  Maintenance: String;

function IsLocalCheck: Boolean;
begin
  Result := WizardSilent and (ExpandConstant('{param:LOCALCHECK|0}') = '1');
end;

procedure CurInstallProgressChanged(CurProgress, MaxProgress: Integer);
var
  Percent: Integer;
begin
  if (MaxProgress <= 0) or (ExpandConstant('{param:MINDGAPUI|0}') <> '1') then Exit;
  Percent := Round(100.0 * CurProgress / MaxProgress);
  if Percent <> LastProgress then begin
    LastProgress := Percent;
    SaveStringToFile(ExpandConstant('{src}\progress'), IntToStr(Percent), False);
  end;
end;

procedure UpdateDesktopShortcut;
var
  Link: String;
  Shell, Shortcut: Variant;
begin
  if (ExpandConstant('{param:MINDGAPUI|0}') <> '1') or WizardIsTaskSelected('desktopicon') then Exit;
  Link := ExpandConstant('{userdesktop}\知隙 MindGap.lnk');
  if not FileExists(Link) then Exit;
  try
    Shell := CreateOleObject('WScript.Shell');
    Shortcut := Shell.CreateShortcut(Link);
    if CompareText(Shortcut.TargetPath, ExpandConstant('{app}\MindGap.exe')) = 0 then
      DeleteFile(Link);
  except
    Log('Could not verify the desktop shortcut, keeping it.');
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if (CurStep = ssPostInstall) and not IsLocalCheck then begin
    // Keep the original Inno log and QuietUninstallString, including on upgrades.
    RegWriteStringValue(HKCU, UninstallKey, 'UninstallString',
      '"' + ExpandConstant('{uninstallexe}') + '" /MINDGAPUI=1 /VERYSILENT /NORESTART');
    UpdateDesktopShortcut;
  end;
end;

function InitializeUninstall: Boolean;
var
  Code: Integer;
begin
  Result := True;
  if ExpandConstant('{param:MINDGAPUI|0}') <> '1' then Exit;
  // The installed helper must be unlocked when Inno removes the application.
  Maintenance := ExpandConstant('{tmp}\MindGap.Maintenance.exe');
  if not FileCopy(ExpandConstant('{app}\MindGap.Maintenance.exe'), Maintenance, False) then begin
    MsgBox('找不到卸载界面。请重新安装知隙后重试。', mbError, MB_OK);
    Result := False;
    Exit;
  end;
  Result := Exec(Maintenance, '--confirm "' + ExpandConstant('{app}') + '"',
    ExpandConstant('{tmp}'), SW_SHOWNORMAL, ewWaitUntilTerminated, Code) and (Code = 10);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Code: Integer;
begin
  if (CurUninstallStep = usPostUninstall) and (Maintenance <> '') then
    Exec(Maintenance, '--complete', ExpandConstant('{tmp}'), SW_SHOWNORMAL,
      ewWaitUntilTerminated, Code);
end;
