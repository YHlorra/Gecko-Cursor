; Gecko Cursor Windows Installer (NSIS)
; Compiled on GitHub Actions with makensis.

Unicode True
!include "MUI2.nsh"

Name "Gecko Cursor"
OutFile "GeckoCursor-Windows-Setup.exe"
InstallDir "$LOCALAPPDATA\GeckoCursor"
RequestExecutionLevel user

; Never leave a mixed installation when an older instance still has the
; executable open. Let it restore the pointer normally via its tray menu.
Function .onInit
  System::Call 'kernel32::OpenMutexW(i 0x00100000, i 0, w "Local\GeckoCursor.Desktop.v1") p.r0'
  StrCmp $0 0 ready
  System::Call 'kernel32::CloseHandle(p r0)'
  MessageBox MB_OK|MB_ICONINFORMATION "请先右击托盘里的守宫，选择「退出并恢复系统鼠标」，然后再安装新版。" /SD IDOK
  Abort
  ready:
FunctionEnd

!define MUI_ABORTWARNING
!define MUI_ICON "GeckoCursor.ico"
!define MUI_UNICON "GeckoCursor.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\GeckoCursor.exe"
!define MUI_FINISHPAGE_RUN_NOTCHECKED
!define MUI_FINISHPAGE_RUN_TEXT "立即启动 Gecko Cursor（替换鼠标光标）"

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
  File "THIRD_PARTY_NOTICES.txt"
  SetOutPath "$INSTDIR\sprites"
  File "sprites\gecko_sheet.example.json"

  CreateDirectory "$SMPROGRAMS\GeckoCursor"
  CreateShortcut "$SMPROGRAMS\GeckoCursor\Gecko Cursor.lnk" "$INSTDIR\GeckoCursor.exe"
  CreateShortcut "$SMPROGRAMS\GeckoCursor\Gecko Cursor 伴随模式.lnk" "$INSTDIR\GeckoCursor.exe" "--follow"
  CreateShortcut "$SMPROGRAMS\GeckoCursor\恢复系统鼠标.lnk" "$INSTDIR\GeckoCursor.exe" "--restore-cursor"
  CreateShortcut "$DESKTOP\Gecko Cursor.lnk" "$INSTDIR\GeckoCursor.exe"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\GeckoCursor\卸载 Gecko Cursor.lnk" "$INSTDIR\Uninstall.exe"
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\Gecko Cursor.lnk"
  Delete "$SMPROGRAMS\GeckoCursor\Gecko Cursor.lnk"
  Delete "$SMPROGRAMS\GeckoCursor\Gecko Cursor 伴随模式.lnk"
  Delete "$SMPROGRAMS\GeckoCursor\恢复系统鼠标.lnk"
  Delete "$SMPROGRAMS\GeckoCursor\卸载 Gecko Cursor.lnk"
  RMDir "$SMPROGRAMS\GeckoCursor"
  Delete "$INSTDIR\GeckoCursor.exe"
  Delete "$INSTDIR\README.md"
  Delete "$INSTDIR\THIRD_PARTY_NOTICES.txt"
  Delete "$INSTDIR\Uninstall.exe"
  Delete "$INSTDIR\sprites\gecko_sheet.example.json"
  RMDir "$INSTDIR\sprites"
  RMDir "$INSTDIR"
SectionEnd
