"""Create an owner-only file on Windows before handing its descriptor to Python."""

from __future__ import annotations

import ctypes
from ctypes import wintypes
import msvcrt
import os
from pathlib import Path


class _SecurityAttributes(ctypes.Structure):
    _fields_ = [
        ("length", wintypes.DWORD),
        ("descriptor", wintypes.LPVOID),
        ("inherit_handle", wintypes.BOOL),
    ]


_kernel = ctypes.WinDLL("kernel32", use_last_error=True)
_security = ctypes.WinDLL("advapi32", use_last_error=True)
_convert = _security.ConvertStringSecurityDescriptorToSecurityDescriptorW
_convert.argtypes = (
    wintypes.LPCWSTR,
    wintypes.DWORD,
    ctypes.POINTER(wintypes.LPVOID),
    wintypes.LPDWORD,
)
_convert.restype = wintypes.BOOL
_kernel.LocalFree.argtypes = (wintypes.LPVOID,)
_kernel.LocalFree.restype = wintypes.LPVOID
_kernel.CreateFileW.argtypes = (
    wintypes.LPCWSTR,
    wintypes.DWORD,
    wintypes.DWORD,
    ctypes.POINTER(_SecurityAttributes),
    wintypes.DWORD,
    wintypes.DWORD,
    wintypes.HANDLE,
)
_kernel.CreateFileW.restype = wintypes.HANDLE
_kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
_kernel.CloseHandle.restype = wintypes.BOOL
_kernel.GetVolumeInformationByHandleW.argtypes = (
    wintypes.HANDLE,
    wintypes.LPWSTR,
    wintypes.DWORD,
    wintypes.LPDWORD,
    wintypes.LPDWORD,
    wintypes.LPDWORD,
    wintypes.LPWSTR,
    wintypes.DWORD,
)
_kernel.GetVolumeInformationByHandleW.restype = wintypes.BOOL

_GENERIC_WRITE = 0x40000000
_CREATE_NEW = 1
_FILE_PERSISTENT_ACLS = 0x00000008


def open_private_file(path: Path) -> int:
    """Exclusively create *path* with a protected DACL granting only its owner access."""
    descriptor = wintypes.LPVOID()
    # P blocks parent ACL inheritance; OW is the Windows OWNER RIGHTS SID.
    if not _convert("D:P(A;;FA;;;OW)", 1, ctypes.byref(descriptor), None):
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        attributes = _SecurityAttributes(ctypes.sizeof(_SecurityAttributes), descriptor, False)
        handle = _kernel.CreateFileW(
            str(path), _GENERIC_WRITE, 0, ctypes.byref(attributes), _CREATE_NEW, 0, None
        )
        if handle == wintypes.HANDLE(-1).value:
            raise ctypes.WinError(ctypes.get_last_error())
    finally:
        _kernel.LocalFree(descriptor)

    try:
        # Some volumes accept a security descriptor but cannot persist it.
        flags = wintypes.DWORD()
        if not _kernel.GetVolumeInformationByHandleW(
            handle, None, 0, None, None, ctypes.byref(flags), None, 0
        ):
            raise ctypes.WinError(ctypes.get_last_error())
        if not flags.value & _FILE_PERSISTENT_ACLS:
            raise PermissionError("Secret storage requires a Windows volume with persistent ACLs")
        return msvcrt.open_osfhandle(handle, os.O_WRONLY | os.O_BINARY | os.O_NOINHERIT)
    except BaseException:
        _kernel.CloseHandle(handle)
        path.unlink(missing_ok=True)
        raise
