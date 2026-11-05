#Requires AutoHotkey v2.0
#SingleInstance Off
; CLI entry for Chrome Native Messaging host.
; Usage: AutoHotkey64.exe bridge-entry.ahk <action>
;
; Place UIA v2 under ahk\Lib\ and replace the stub calls below with your
; real Imprivata-v3.ahk / LOAHotkeys.ahk entry points.

#Include "*i Lib\UIA.ahk"

action := A_Args.Length ? StrLower(Trim(A_Args[1])) : ""

; When you drop the real scripts on the share, either:
;   1) #Include them and call their functions, or
;   2) Run them with a parameter if they already support CLI.
;
; Stub behavior: show which action was requested so host wiring can be tested.

switch action {
  case "imprivata-locate", "imprivata-suspend", "imprivata-activate":
    ; #Include "Imprivata-v3.ahk"   ; uncomment when file is present
    ; Example: LocateUser() / SuspendUser() / ActivateUser()
    MsgBox "AHK bridge stub received:`n`n" action "`n`nWire this case to Imprivata-v3.ahk.", "PVHMC Slash AHK", "Iconi"
  case "loa-process", "loa-validate":
    ; #Include "LOAHotkeys.ahk"
    ; Example: ProcessLOATicket(action = "loa-validate")
    MsgBox "AHK bridge stub received:`n`n" action "`n`nWire this case to LOAHotkeys.ahk.", "PVHMC Slash AHK", "Iconi"
  default:
    MsgBox "Unknown or missing action.`n`nPass one of:`nimprivata-locate`nimprivata-suspend`nimprivata-activate`nloa-process`nloa-validate", "PVHMC Slash AHK", "Iconx"
    ExitApp 1
}

ExitApp 0
