using System.Runtime.InteropServices;

namespace TubeTranscript;

internal sealed class WindowsCredential(string target)
{
    private const uint Generic = 1;
    private const uint PersistLocalMachine = 2;
    private const int NotFound = 1168;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct Credential
    {
        public uint Flags;
        public uint Type;
        public string TargetName;
        public IntPtr Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public uint BlobSize;
        public IntPtr Blob;
        public uint Persist;
        public uint AttributeCount;
        public IntPtr Attributes;
        public IntPtr TargetAlias;
        public string UserName;
    }

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredReadW(string name, uint type, uint flags, out IntPtr credential);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredWriteW(ref Credential credential, uint flags);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredDeleteW(string name, uint type, uint flags);
    [DllImport("advapi32.dll")]
    private static extern void CredFree(IntPtr credential);

    private static InvalidOperationException AccessError(int error) =>
        new($"無法存取 Windows 認證管理員（{error}）。");

    internal string? Read()
    {
        if (!CredReadW(target, Generic, 0, out var pointer))
        {
            var error = Marshal.GetLastWin32Error();
            if (error == NotFound) return null;
            throw AccessError(error);
        }
        try
        {
            var value = Marshal.PtrToStructure<Credential>(pointer);
            return Marshal.PtrToStringUni(value.Blob, checked((int)value.BlobSize / sizeof(char)));
        }
        finally { CredFree(pointer); }
    }

    internal void Save(string key)
    {
        var value = new Credential
        {
            Type = Generic, TargetName = target, UserName = "AssemblyAI",
            Persist = PersistLocalMachine, BlobSize = checked((uint)key.Length * sizeof(char)),
            Blob = Marshal.StringToCoTaskMemUni(key)
        };
        try
        {
            if (!CredWriteW(ref value, 0)) throw AccessError(Marshal.GetLastWin32Error());
        }
        finally { Marshal.ZeroFreeCoTaskMemUnicode(value.Blob); }
    }

    internal void Clear()
    {
        if (CredDeleteW(target, Generic, 0)) return;
        var error = Marshal.GetLastWin32Error();
        if (error != NotFound) throw AccessError(error);
    }
}
