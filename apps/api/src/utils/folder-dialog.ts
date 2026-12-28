import { runProcessCapture } from '../providers/provider-registry';

/**
 * The File Explorer window Windows apps use today. The FolderBrowserDialog that PowerShell offers is the
 * small tree from Windows 95, so this asks for the current one (IFileOpenDialog) directly.
 */
const DIALOG = `
using System;
using System.Runtime.InteropServices;

public static class FolderDialog {
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialog { }

  // Methods must stay in this order: it is the order Windows defines them in.
  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileDialog {
    [PreserveSig] int Show(IntPtr owner);
    void SetFileTypes(uint count, IntPtr types);
    void SetFileTypeIndex(uint index);
    void GetFileTypeIndex(out uint index);
    void Advise(IntPtr events, out uint cookie);
    void Unadvise(uint cookie);
    void SetOptions(uint options);
    void GetOptions(out uint options);
    void SetDefaultFolder(IShellItem item);
    void SetFolder(IShellItem item);
    void GetFolder(out IShellItem item);
    void GetCurrentSelection(out IShellItem item);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
    void GetFileName(out IntPtr name);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void GetResult(out IShellItem item);
  }

  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(IntPtr context, ref Guid handler, ref Guid iid, out IntPtr result);
    void GetParent(out IShellItem parent);
    void GetDisplayName(uint form, out IntPtr name);
  }

  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr context, ref Guid iid, out IShellItem item);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("uxtheme.dll", EntryPoint = "#135")] static extern int SetPreferredAppMode(int mode);

  const uint PickFolders = 0x20, FileSystemOnly = 0x40, MustExist = 0x800, FileSystemPath = 0x80058000;
  const int Cancelled = unchecked((int)0x800704C7);

  // Sharp text, and dark when Windows is dark. Older versions of Windows lack these, which does no harm.
  public static void MatchWindows() {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }
    if (Environment.OSVersion.Version.Build >= 18362) {
      try { SetPreferredAppMode(1); } catch (EntryPointNotFoundException) { }
    }
  }

  public static string Choose(IntPtr owner, string start, string title) {
    var dialog = (IFileDialog)new FileOpenDialog();
    uint options;
    dialog.GetOptions(out options);
    dialog.SetOptions(options | PickFolders | FileSystemOnly | MustExist);
    dialog.SetTitle(title);
    try {
      IShellItem folder;
      var iid = typeof(IShellItem).GUID;
      SHCreateItemFromParsingName(start, IntPtr.Zero, ref iid, out folder);
      dialog.SetFolder(folder);
    } catch (Exception) { /* Windows then opens the folder used last. */ }
    int result = dialog.Show(owner);
    if (result == Cancelled) return "";
    Marshal.ThrowExceptionForHR(result);
    IShellItem chosen;
    IntPtr name;
    dialog.GetResult(out chosen);
    chosen.GetDisplayName(FileSystemPath, out name);
    try { return Marshal.PtrToStringUni(name); } finally { Marshal.FreeCoTaskMem(name); }
  }
}`;

const SCRIPT = [
  "$ErrorActionPreference = 'Stop';",
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;',
  'Add-Type -TypeDefinition $env:DEVRELAY_DIALOG;',
  '[FolderDialog]::MatchWindows();',
  'Add-Type -AssemblyName System.Windows.Forms;',
  // An unseen window on top of the others, so the dialog does not open behind DevRelay.
  '$top = New-Object System.Windows.Forms.Form; $top.TopMost = $true; $top.ShowIcon = $false;',
  "[Console]::Out.Write([FolderDialog]::Choose($top.Handle, $env:DEVRELAY_START_DIR, 'Choose the project folder'))",
].join(' ');

/** Returns the chosen folder, null when the user cancelled, or throws when no window could be opened. */
export async function chooseFolder(startDir: string): Promise<string | null> {
  // Both values travel as environment variables, so a path can never be read as PowerShell code.
  const result = await runProcessCapture('powershell.exe', ['-NoProfile', '-STA', '-Command', SCRIPT], {
    timeoutMs: 300_000,
    env: { ...process.env, DEVRELAY_DIALOG: DIALOG, DEVRELAY_START_DIR: startDir },
  });
  if (result.exitCode !== 0 && !result.timedOut) throw new Error(result.stderr.trim() || 'The folder window failed.');
  return result.stdout.trim() || null;
}
