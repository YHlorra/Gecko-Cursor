; Gecko Cursor Windows Installer (NSIS)
; Compiled automatically on GitHub Actions (windows-latest) with `makensis`.

Unicode True
!include "MUI2.nsh"

Name "蜜橘守宫 Gecko Cursor"
OutFile "GeckoCursor-Windows-Setup.exe"
InstallDir "$LOCALAPPDATA\GeckoCursor"
RequestExecutionLevel user

!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\GeckoCursor.exe"
!define MUI_FINISHPAGE_RUN_TEXT "立即启动蜜橘守宫（替换鼠标光标）"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"

Section "Main"
  SetOutPath "$INSTDIR"
  File "GeckoCursor.exe"
  File "README.md"
  SetOutPath "$INSTDIR\sprites"
  File "sprites\gecko_sheet.example.json"

  CreateDirectory "$SMPROGRAMS\GeckoCursor"
  CreateShortcut "$SMPROGRAMS\GeckoCursor\蜜橘守宫.lnk" "$INSTDIR\GeckoCursor.exe"
  CreateShortcut "$DESKTOP\蜜橘守宫.lnk" "$INSTDIR\GeckoCursor.exe"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\GeckoCursor\卸载蜜橘守宫.lnk" "$INSTDIR\Uninstall.exe"
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\蜜橘守宫.lnk"
  RMDir /r "$SMPROGRAMS\GeckoCursor"
  RMDir /r "$INSTDIR"
SectionEnd
