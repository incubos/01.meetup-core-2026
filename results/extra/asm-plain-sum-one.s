+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x1a8
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x194
+0x24: ldr w29, [x1, #0x10]
+0x28: add x1, x27, x29, lsl #3
+0x2c: ldr w17, [x1, #0xc]  ; implicit exception: dispatches to +0x174
+0x30: cbz w17, #+0x154
+0x34: sub w10, w17, #1
+0x38: cmp w10, w17
+0x3c: b.hs #+0x15c
+0x40: sub w12, w17, #0xf
+0x44: mov w10, #1
+0x48: ldr x0, [x1, #0x10]
+0x4c: cmp w12, #1
+0x50: b.le #+0x11c
+0x54: mov w11, #0x3e80
+0x58: sub w14, w17, w10
+0x5c: cmp w12, w10
+0x60: sub w13, w14, #0xf
+0x64: csel w13, wzr, w13, lt
+0x68: mov w8, #0x3e80
+0x6c: cmp w13, w8
+0x70: csel w13, w11, w13, hi
+0x74: add w14, w13, w10
+0x78: nop 
+0x7c: nop 
+0x80: add x2, x1, w10, sxtw #3
+0x84: ldp x13, x15, [x2, #0x10]
+0x88: add x13, x0, x13
+0x8c: ldr x16, [x2, #0x20]
+0x90: add x13, x13, x15
+0x94: ldr x15, [x2, #0x28]
+0x98: add x13, x13, x16
+0x9c: ldr x16, [x2, #0x30]
+0xa0: add x13, x13, x15
+0xa4: ldr x15, [x2, #0x38]
+0xa8: add x13, x13, x16
+0xac: ldr x16, [x2, #0x40]
+0xb0: add x13, x13, x15
+0xb4: ldr x15, [x2, #0x48]
+0xb8: add x13, x13, x16
+0xbc: ldr x16, [x2, #0x50]
+0xc0: add x13, x13, x15
+0xc4: ldr x0, [x2, #0x58]
+0xc8: add x13, x13, x16
+0xcc: ldr x15, [x2, #0x60]
+0xd0: add x13, x13, x0
+0xd4: ldr x16, [x2, #0x68]
+0xd8: add x13, x13, x15
+0xdc: ldr x0, [x2, #0x70]
+0xe0: add x13, x13, x16
+0xe4: ldr x15, [x2, #0x78]
+0xe8: add x13, x13, x0
+0xec: ldr x16, [x2, #0x80]
+0xf0: add x13, x13, x15
+0xf4: ldr x0, [x2, #0x88]
+0xf8: add x13, x13, x16
+0xfc: add w10, w10, #0x10
+0x100: add x0, x13, x0
+0x104: cmp w10, w14
+0x108: b.lt #+0x80
+0x10c: ldr x13, [x28, #0x30]  ; ImmutableOopMap {c_rarg1=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.VectorSumBench::oneSum@27 (line 64)
+0x110: ldr wzr, [x13]  ;   {poll}
+0x114: cmp w10, w12
+0x118: b.lt #+0x58
+0x11c: cmp w10, w17
+0x120: b.ge #+0x13c
+0x124: add x11, x1, w10, sxtw #3
+0x128: ldr x11, [x11, #0x10]
+0x12c: add w10, w10, #1
+0x130: add x0, x0, x11
+0x134: cmp w10, w17
+0x138: b.lt #+0x124
+0x13c: ldp x29, x30, [sp, #0x20]
+0x140: add sp, sp, #0x30
+0x144: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x148: cmp sp, x8
+0x14c: b.hi #+0x188
+0x150: ret 
+0x154: mov x0, xzr
+0x158: b #+0x13c
+0x15c: mov w1, #-0x92
+0x160: str w17, [sp]
+0x164: bl #<outside>  ; ImmutableOopMap {rfp=NarrowOop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.VectorSumBench::oneSum@14 (line 64)
    ;   {runtime_call UncommonTrapBlob}
+0x168: nop  ;   {post_call_nop}
+0x16c: movk xzr, #0x280
+0x170: movk xzr, #0x100
+0x174: mov w1, #-0xa
+0x178: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.cpu.VectorSumBench::oneSum@13 (line 64)
    ;   {runtime_call UncommonTrapBlob}
+0x17c: nop  ;   {post_call_nop}
+0x180: movk xzr, #0x294
+0x184: movk xzr, #0x200
+0x188: adr x8, #+0x144  ;   {internal_word}
+0x18c: str x8, [x28, #0x4c0]
+0x190: b #<outside>  ;   {runtime_call SafepointBlob}
+0x194: mov x8, #0x180  ;   {runtime_call Stub::method_entry_barrier}
+0x198: movk x8, #0x27b8, lsl #16
+0x19c: movk x8, #1, lsl #32
+0x1a0: blr x8
+0x1a4: b #+0x24
+0x1a8: udf #1  ;   {entry_guard}
+0x1ac: udf #0
