package main

import "unsafe"

// ptrOf is where b starts in the module's memory, as the plugin reads it.
func ptrOf(b []byte) int32 { return int32(uintptr(unsafe.Pointer(unsafe.SliceData(b)))) }
