Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "D:\PowerampDesktop"
WshShell.Run """D:\PowerampDesktop\node_modules\.bin\electron.cmd"" .", 0, False
