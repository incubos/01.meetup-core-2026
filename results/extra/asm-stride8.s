+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x1e4
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1d0
+0x24: ldr w29, [x1, #0x10]
+0x28: add x1, x27, x29, lsl #3
+0x2c: ldr w15, [x1, #0xc]  ; implicit exception: dispatches to +0x1b0
+0x30: cbz w15, #+0x178
+0x34: sxtw x10, w15
+0x38: add x11, x10, #7
+0x3c: and x11, x11, #0xfffffffffffffff8
+0x40: mov x12, #-8
+0x44: add x11, x12, w11, sxtw
+0x48: cmp x11, x10
+0x4c: b.hs #+0x180
+0x50: mov w8, #0x7ffffff8
+0x54: cmp w15, w8
+0x58: b.gt #+0x198
+0x5c: sub w12, w15, #0x78
+0x60: mov w10, #8
+0x64: ldr x0, [x1, #0x10]
+0x68: cmp w12, #8
+0x6c: b.le #+0x140
+0x70: mov w11, #0xf400
+0x74: movk w11, #1, lsl #16
+0x78: sub w13, w15, w10
+0x7c: cmp w12, w10
+0x80: sub w14, w13, #0x78
+0x84: csel w14, wzr, w14, lt
+0x88: mov w8, #0xf400
+0x8c: movk w8, #1, lsl #16
+0x90: cmp w14, w8
+0x94: csel w14, w11, w14, hi
+0x98: add w14, w14, w10
+0x9c: nop 
+0xa0: add x2, x1, w10, sxtw #3
+0xa4: ldr x13, [x2, #0x10]
+0xa8: ldr x16, [x2, #0x50]
+0xac: add x13, x0, x13
+0xb0: ldr x17, [x2, #0x90]
+0xb4: add x13, x13, x16
+0xb8: ldr x16, [x2, #0xd0]
+0xbc: add x13, x13, x17
+0xc0: ldr x17, [x2, #0x110]
+0xc4: add x13, x13, x16
+0xc8: ldr x16, [x2, #0x150]
+0xcc: add x13, x13, x17
+0xd0: ldr x17, [x2, #0x190]
+0xd4: add x13, x13, x16
+0xd8: ldr x16, [x2, #0x1d0]
+0xdc: add x13, x13, x17
+0xe0: ldr x17, [x2, #0x210]
+0xe4: add x13, x13, x16
+0xe8: ldr x0, [x2, #0x250]
+0xec: add x13, x13, x17
+0xf0: ldr x16, [x2, #0x290]
+0xf4: add x13, x13, x0
+0xf8: ldr x17, [x2, #0x2d0]
+0xfc: add x13, x13, x16
+0x100: ldr x0, [x2, #0x310]
+0x104: add x13, x13, x17
+0x108: ldr x16, [x2, #0x350]
+0x10c: add x13, x13, x0
+0x110: ldr x17, [x2, #0x390]
+0x114: add x13, x13, x16
+0x118: ldr x0, [x2, #0x3d0]
+0x11c: add x13, x13, x17
+0x120: add w10, w10, #0x80
+0x124: add x0, x13, x0
+0x128: cmp w10, w14
+0x12c: b.lt #+0xa0
+0x130: ldr x13, [x28, #0x30]  ; ImmutableOopMap {c_rarg1=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.StrideBench::stride8@27 (line 105)
+0x134: ldr wzr, [x13]  ;   {poll}
+0x138: cmp w10, w12
+0x13c: b.lt #+0x78
+0x140: cmp w10, w15
+0x144: b.ge #+0x160
+0x148: add x11, x1, w10, sxtw #3
+0x14c: ldr x11, [x11, #0x10]
+0x150: add w10, w10, #8
+0x154: add x0, x0, x11
+0x158: cmp w10, w15
+0x15c: b.lt #+0x148
+0x160: ldp x29, x30, [sp, #0x20]
+0x164: add sp, sp, #0x30
+0x168: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x16c: cmp sp, x8
+0x170: b.hi #+0x1c4
+0x174: ret 
+0x178: mov x0, xzr
+0x17c: b #+0x160
+0x180: mov w1, #-0x92
+0x184: str w15, [sp]
+0x188: bl #<outside>  ; ImmutableOopMap {rfp=NarrowOop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.StrideBench::stride8@14 (line 105)
    ;   {runtime_call UncommonTrapBlob}
+0x18c: nop  ;   {post_call_nop}
+0x190: movk xzr, #0x2a4
+0x194: movk xzr, #0x100
+0x198: mov w1, #-0x9a
+0x19c: str w15, [sp]
+0x1a0: bl #<outside>  ; ImmutableOopMap {rfp=NarrowOop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.StrideBench::stride8@14 (line 105)
    ;   {runtime_call UncommonTrapBlob}
+0x1a4: nop  ;   {post_call_nop}
+0x1a8: movk xzr, #0x2bc
+0x1ac: movk xzr, #0x200
+0x1b0: mov w1, #-0xa
+0x1b4: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.cpu.StrideBench::stride8@13 (line 105)
    ;   {runtime_call UncommonTrapBlob}
+0x1b8: nop  ;   {post_call_nop}
+0x1bc: movk xzr, #0x2d0
+0x1c0: movk xzr, #0x300
+0x1c4: adr x8, #+0x168  ;   {internal_word}
+0x1c8: str x8, [x28, #0x4c0]
+0x1cc: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1d0: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x1d4: movk x8, #0x1fd4, lsl #16
+0x1d8: movk x8, #1, lsl #32
+0x1dc: blr x8
+0x1e0: b #+0x24
+0x1e4: udf #1  ;   {entry_guard}
