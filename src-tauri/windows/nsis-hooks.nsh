; Tauri's stock NSIS uninstaller cleans %APPDATA%/%LOCALAPPDATA%\<bundle-id> when the user
; ticks "Delete the application data", but Ellinify stores settings under %APPDATA%\Ellinify and
; logs/cache under %LOCALAPPDATA%\Ellinify (the same folder as the per-user install dir).
; Remove those known paths only when the checkbox is selected and this is not an update.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    RmDir /r "$APPDATA\Ellinify"
    RmDir /r "$LOCALAPPDATA\Ellinify\cache"
    RmDir /r "$LOCALAPPDATA\Ellinify\logs"
    RMDir "$LOCALAPPDATA\Ellinify"
  ${EndIf}
!macroend
