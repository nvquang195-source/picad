; Bộ cài PiCAD cho Windows (NSIS). Tác giả: Nguyễn Văn Quang.
; Dựng bằng: node scripts/build-desktop.mjs --win
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!ifndef VERSION
  !define VERSION "3.2.0"
!endif
!ifndef SRC
  !define SRC "..\desktop-out\stage"
!endif
!ifndef OUT
  !define OUT "..\desktop-out\PiCAD-Setup-${VERSION}.exe"
!endif
!define APP "PiCAD"
!define EXE "PiCAD.exe"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\vn.nguyenvanquang.picad"

Name "${APP} ${VERSION}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\${APP}"
InstallDirRegKey HKCU "Software\${APP}" "InstallDir"
RequestExecutionLevel user
BrandingText "PiCAD – Nguyễn Văn Quang"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "CompanyName" "Nguyễn Văn Quang"
VIAddVersionKey "FileDescription" "Cài đặt PiCAD – Xem và đo bản vẽ DWG/DXF"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "© Nguyễn Văn Quang"

!include "MUI2.nsh"
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Cài đặt PiCAD ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "PiCAD giúp xem và đo bản vẽ DWG/DXF: khoảng cách, diện tích, góc, bán kính, có bắt điểm như CAD.$\r$\n$\r$\nPhần mềm do Nguyễn Văn Quang viết. Chạy hoàn toàn trên máy, không cần mạng, không gửi bản vẽ đi đâu.$\r$\n$\r$\nBấm Tiếp để tiếp tục."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Mở PiCAD ngay"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Vietnamese"

!macro AssocExt EXT DESC
  WriteRegStr HKCU "Software\Classes\PiCAD${EXT}" "" "${DESC}"
  WriteRegStr HKCU "Software\Classes\PiCAD${EXT}\DefaultIcon" "" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\Classes\PiCAD${EXT}\shell\open" "FriendlyAppName" "PiCAD"
  WriteRegStr HKCU "Software\Classes\PiCAD${EXT}\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  ; chỉ thêm vào "Mở bằng", không giành quyền mặc định của AutoCAD
  WriteRegStr HKCU "Software\Classes\${EXT}\OpenWithProgids" "PiCAD${EXT}" ""
  WriteRegStr HKCU "Software\Classes\Applications\${EXE}\SupportedTypes" "${EXT}" ""
!macroend

Section "PiCAD" SecMain
  ; đóng PiCAD đang chạy (nếu có) để ghi đè được khi cập nhật
  nsExec::Exec 'taskkill /IM ${EXE} /F'
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\resources"
  File /r "${SRC}\*.*"
  File "icon.ico"
  WriteUninstaller "$INSTDIR\Uninstall PiCAD.exe"

  CreateShortcut "$DESKTOP\PiCAD.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\icon.ico" 0
  CreateShortcut "$SMPROGRAMS\PiCAD.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\icon.ico" 0

  WriteRegStr HKCU "Software\${APP}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Classes\Applications\${EXE}\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\${EXE}" "FriendlyAppName" "PiCAD"
  !insertmacro AssocExt ".dwg" "Bản vẽ DWG"
  !insertmacro AssocExt ".dxf" "Bản vẽ DXF"

  WriteRegStr HKCU "${UNKEY}" "DisplayName" "PiCAD"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "Nguyễn Văn Quang"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall PiCAD.exe"'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM ${EXE} /F'
  Delete "$DESKTOP\PiCAD.lnk"
  Delete "$SMPROGRAMS\PiCAD.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Classes\PiCAD.dwg"
  DeleteRegKey HKCU "Software\Classes\PiCAD.dxf"
  DeleteRegValue HKCU "Software\Classes\.dwg\OpenWithProgids" "PiCAD.dwg"
  DeleteRegValue HKCU "Software\Classes\.dxf\OpenWithProgids" "PiCAD.dxf"
  DeleteRegKey HKCU "Software\Classes\Applications\${EXE}"
  DeleteRegKey HKCU "Software\${APP}"
  DeleteRegKey HKCU "${UNKEY}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
