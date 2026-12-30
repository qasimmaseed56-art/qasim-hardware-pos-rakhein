; Makes MeezanPOS-Setup.exe (Inno Setup 6). Built in .github/workflows/windows.yml: iscc /DVersion=... windows\installer.iss
; C:\MeezanPOS\app and \node are the program and are replaced by every update. \data, \backups and \bill-pdf belong to the
; shop: no update and no uninstall ever touches them.
#ifndef Version
  #define Version "0.0.0"
#endif

[Setup]
AppId={{6B0C1F0E-6E0B-4C55-9D0B-2F5B7C5B9A41}
AppName=Meezan POS
AppVersion={#Version}
AppPublisher=Meezan Hardware and Paint Store
DefaultDirName={sd}\MeezanPOS
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..\dist
OutputBaseFilename=MeezanPOS-Setup
SetupIconFile=meezan.ico
UninstallDisplayIcon={app}\MeezanPOS.exe
WizardStyle=modern
Compression=lzma2
SolidCompression=yes
CloseApplications=no

[InstallDelete]
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\node"

[Files]
Source: "..\dist\files\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autodesktop}\Meezan POS"; Filename: "{app}\MeezanPOS.exe"
Name: "{autoprograms}\Meezan POS"; Filename: "{app}\MeezanPOS.exe"

[Run]
Filename: "{app}\MeezanPOS.exe"; Description: "Meezan POS kholein"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/F /IM MeezanServer.exe"; Flags: runhidden; RunOnceId: "StopShop"

[UninstallDelete]
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\node"
Type: filesandordirs; Name: "{app}\window"

[Code]
var
  OldPage: TInputDirWizardPage;

function HasData(): Boolean;
begin
  Result := FileExists(ExpandConstant('{sd}\MeezanPOS\data\shop.db'));
end;

procedure InitializeWizard();
begin
  OldPage := CreateInputDirPage(wpWelcome, 'Purana data',
    'Kya ye software is computer par pehle se START.bat se chalta tha?',
    'Agar haan, to us ka purana folder chunein (jis mein START.bat hai). Saare bill, stock aur khata naye software mein aa jayenge. ' +
    'Purana folder waisa hi rahega.' + #13#10#13#10 + 'Agar pehli dafa laga rahe hain to khaali chhor dein aur Next dabayein.',
    False, '');
  OldPage.Add('');
  // For an install without questions: MeezanPOS-Setup.exe /VERYSILENT /OLD=C:\shop\...
  OldPage.Values[0] := ExpandConstant('{param:OLD|}');
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  // An update: the data is already here.
  Result := (PageID = OldPage.ID) and HasData();
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if (CurPageID = OldPage.ID) and (OldPage.Values[0] <> '') and not FileExists(AddBackslash(OldPage.Values[0]) + 'data\shop.db') then
  begin
    MsgBox('Is folder mein dukaan ka data (data\shop.db) nahi mila. START.bat wala folder chunein, ya khaali chhor dein.', mbError, MB_OK);
    Result := False;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  // The running version is stopped so that its files can be replaced. The database is safe at any moment.
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM MeezanServer.exe', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Sleep(500);
  Result := '';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
begin
  if (CurStep = ssPostInstall) and (OldPage.Values[0] <> '') and not HasData() then
  begin
    WizardForm.StatusLabel.Caption := 'Purana data laya ja raha hai...';
    if not Exec(ExpandConstant('{app}\node\MeezanServer.exe'),
      '--no-warnings "' + ExpandConstant('{app}\app\take-old-data.mjs') + '" "' + RemoveBackslashUnlessRoot(OldPage.Values[0]) + '" "' + ExpandConstant('{app}') + '"',
      '', SW_HIDE, ewWaitUntilTerminated, Code) or (Code <> 0) then
      SuppressibleMsgBox('Purana data nahi aa saka (code ' + IntToStr(Code) + '). Purana folder bilkul mehfooz hai. ' +
        'Naye software mein abhi bill na banayein, aur is message ki photo bhej dein.', mbCriticalError, MB_OK, IDOK);
  end;
end;
