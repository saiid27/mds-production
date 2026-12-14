param([Parameter(Mandatory=$true)][string]$PrinterName)
$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class MdsRawPrinter {
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public class DOCINFO { public string pDocName="MDS receipt"; public string pOutputFile=null; public string pDataType="RAW"; }
 [DllImport("winspool.drv", EntryPoint="OpenPrinterW", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool OpenPrinter(string n,out IntPtr h,IntPtr d);
 [DllImport("winspool.drv", EntryPoint="StartDocPrinterW", CharSet=CharSet.Unicode, SetLastError=true)] public static extern int StartDocPrinter(IntPtr h,int l,[In] DOCINFO d);
 [DllImport("winspool.drv",SetLastError=true)] public static extern bool StartPagePrinter(IntPtr h);
 [DllImport("winspool.drv",SetLastError=true)] public static extern bool WritePrinter(IntPtr h,byte[] b,int c,out int w);
 [DllImport("winspool.drv")] public static extern bool EndPagePrinter(IntPtr h);
 [DllImport("winspool.drv")] public static extern bool EndDocPrinter(IntPtr h);
 [DllImport("winspool.drv")] public static extern bool ClosePrinter(IntPtr h);
}
'@
$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())
$handle = [IntPtr]::Zero
if (-not [MdsRawPrinter]::OpenPrinter($PrinterName,[ref]$handle,[IntPtr]::Zero)) { throw 'printer_open_failed' }
$doc = $false
$page = $false
try {
 if ([MdsRawPrinter]::StartDocPrinter($handle,1,[MdsRawPrinter+DOCINFO]::new()) -eq 0) { throw 'printer_document_failed' }; $doc=$true
 if (-not [MdsRawPrinter]::StartPagePrinter($handle)) { throw 'printer_page_failed' }; $page=$true
 $written=0
 if (-not [MdsRawPrinter]::WritePrinter($handle,$bytes,$bytes.Length,[ref]$written) -or $written -ne $bytes.Length) { throw 'printer_write_failed' }
} finally {
 if ($page) { [void][MdsRawPrinter]::EndPagePrinter($handle) }
 if ($doc) { [void][MdsRawPrinter]::EndDocPrinter($handle) }
 [void][MdsRawPrinter]::ClosePrinter($handle)
}
