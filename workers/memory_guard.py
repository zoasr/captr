"""Recycle a worker before its private memory grows without bound.

The Rust host already restarts a worker that exits, so the guard only needs to
end the process cleanly after a response is written.
"""

import ctypes
import sys


class _MemoryCounters(ctypes.Structure):
    _fields_ = [
        ("cb", ctypes.c_uint32),
        ("PageFaultCount", ctypes.c_uint32),
        ("PeakWorkingSetSize", ctypes.c_size_t),
        ("WorkingSetSize", ctypes.c_size_t),
        ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
        ("QuotaPagedPoolUsage", ctypes.c_size_t),
        ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
        ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
        ("PagefileUsage", ctypes.c_size_t),
        ("PeakPagefileUsage", ctypes.c_size_t),
    ]


def _windows_private_bytes():
    kernel32 = ctypes.windll.kernel32
    get_memory_info = getattr(kernel32, "K32GetProcessMemoryInfo", None)
    if get_memory_info is None:
        get_memory_info = ctypes.windll.psapi.GetProcessMemoryInfo
    get_memory_info.argtypes = [
        ctypes.c_void_p,
        ctypes.POINTER(_MemoryCounters),
        ctypes.c_uint32,
    ]
    get_memory_info.restype = ctypes.c_int
    get_process = kernel32.GetCurrentProcess
    get_process.restype = ctypes.c_void_p

    counters = _MemoryCounters()
    counters.cb = ctypes.sizeof(counters)
    if not get_memory_info(get_process(), ctypes.byref(counters), counters.cb):
        return None
    return counters.PagefileUsage


def _linux_private_bytes():
    try:
        with open("/proc/self/status", encoding="ascii") as status:
            for line in status:
                if line.startswith("VmRSS:"):
                    return int(line.split()[1]) * 1024
    except OSError:
        pass
    return None


def private_bytes():
    if sys.platform == "win32":
        return _windows_private_bytes()
    if sys.platform.startswith("linux"):
        return _linux_private_bytes()
    return None


def exceeds_limit(limit_mb):
    used = private_bytes()
    return used is not None and used >= limit_mb * 1024 * 1024


if __name__ == "__main__":
    used = private_bytes()
    assert used is None or used > 0, used
    assert exceeds_limit(1), "1 MB limit should always be exceeded"
