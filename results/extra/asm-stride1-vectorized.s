+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x210
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1fc
+0x24: ldr w29, [x1, #0x10]
+0x28: add x16, x27, x29, lsl #3
+0x2c: ldr w15, [x16, #0xc]  ; implicit exception: dispatches to +0x1dc
+0x30: mov x17, xzr
+0x34: cbz w15, #+0x1b4
+0x38: mov w10, w16
+0x3c: mov w12, #-0x80
+0x40: sub w10, w12, w10
+0x44: lsr w11, w10, #3
+0x48: sub w10, w11, #1
+0x4c: ubfx x10, x10, #0, #1
+0x50: sxtw x11, w15
+0x54: add x10, x10, #1
+0x58: cmp x10, x11
+0x5c: csel x11, x10, x11, lt
+0x60: sub w10, w15, #0x1f
+0x64: mov w11, w11
+0x68: sub w13, w15, #1
+0x6c: mov w12, wzr
+0x70: cmp w13, w15
+0x74: b.hs #+0x1bc
+0x78: add x13, x16, w12, sxtw #3
+0x7c: ldr x13, [x13, #0x10]
+0x80: add x17, x17, x13
+0x84: add w13, w12, #1
+0x88: cmp w13, w11
+0x8c: b.ge #+0x98
+0x90: mov w12, w13
+0x94: b #+0x78
+0x98: cmp w13, w10
+0x9c: b.ge #+0x1d4
+0xa0: add w13, w12, #1
+0xa4: movi v16.2d, #0000000000000000
+0xa8: mov w12, #0x7d00
+0xac: sub w11, w15, w13
+0xb0: sub w14, w11, #0x1f
+0xb4: cmp w10, w13
+0xb8: csel w14, wzr, w14, lt
+0xbc: mov w8, #0x7d00
+0xc0: cmp w14, w8
+0xc4: csel w14, w12, w14, hi
+0xc8: add w11, w14, w13
+0xcc: nop 
+0xd0: add x14, x16, w13, sxtw #3
+0xd4: ldr q17, [x14, #0x10]
+0xd8: ldr q18, [x14, #0x20]
+0xdc: add v16.2d, v17.2d, v16.2d
+0xe0: ldr q17, [x14, #0x30]
+0xe4: add v16.2d, v16.2d, v18.2d
+0xe8: ldr q18, [x14, #0x40]
+0xec: add v16.2d, v17.2d, v16.2d
+0xf0: ldr q17, [x14, #0x50]
+0xf4: add v16.2d, v16.2d, v18.2d
+0xf8: ldr q18, [x14, #0x60]
+0xfc: add v16.2d, v16.2d, v17.2d
+0x100: ldr q17, [x14, #0x70]
+0x104: add v16.2d, v16.2d, v18.2d
+0x108: ldr q18, [x14, #0x80]
+0x10c: add v16.2d, v16.2d, v17.2d
+0x110: ldr q17, [x14, #0x90]
+0x114: add v16.2d, v16.2d, v18.2d
+0x118: ldr q18, [x14, #0xa0]
+0x11c: add v16.2d, v17.2d, v16.2d
+0x120: ldr q17, [x14, #0xb0]
+0x124: add v16.2d, v18.2d, v16.2d
+0x128: ldr q18, [x14, #0xc0]
+0x12c: add v16.2d, v17.2d, v16.2d
+0x130: ldr q17, [x14, #0xd0]
+0x134: add v16.2d, v18.2d, v16.2d
+0x138: ldr q18, [x14, #0xe0]
+0x13c: add v16.2d, v17.2d, v16.2d
+0x140: ldr q17, [x14, #0xf0]
+0x144: add v16.2d, v18.2d, v16.2d
+0x148: ldr q18, [x14, #0x100]
+0x14c: add v16.2d, v17.2d, v16.2d
+0x150: add v16.2d, v18.2d, v16.2d
+0x154: add w13, w13, #0x20
+0x158: cmp w13, w11
+0x15c: b.lt #+0xd0
+0x160: ldr x11, [x28, #0x30]
+0x164: addp d17, v16.2d
+0x168: mov x0, v17.d[0]
+0x16c: add x0, x0, x17  ; ImmutableOopMap {r16=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.StrideBench::stride1@27 (line 60)
+0x170: ldr wzr, [x11]  ;   {poll}
+0x174: cmp w13, w10
+0x178: b.lt #+0xac
+0x17c: cmp w13, w15
+0x180: b.ge #+0x19c
+0x184: add x10, x16, w13, sxtw #3
+0x188: ldr x10, [x10, #0x10]
+0x18c: add x0, x0, x10
+0x190: add w13, w13, #1
+0x194: cmp w13, w15
+0x198: b.lt #+0x184
+0x19c: ldp x29, x30, [sp, #0x20]
+0x1a0: add sp, sp, #0x30
+0x1a4: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x1a8: cmp sp, x8
+0x1ac: b.hi #+0x1f0
+0x1b0: ret 
+0x1b4: mov x0, xzr
+0x1b8: b #+0x19c
+0x1bc: mov w1, #-0x92
+0x1c0: str w15, [sp]
+0x1c4: bl #<outside>  ; ImmutableOopMap {rfp=NarrowOop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.StrideBench::stride1@14 (line 60)
    ;   {runtime_call UncommonTrapBlob}
+0x1c8: nop  ;   {post_call_nop}
+0x1cc: movk xzr, #0x2e0
+0x1d0: movk xzr, #0x100
+0x1d4: mov x0, x17
+0x1d8: b #+0x17c
+0x1dc: mov w1, #-0xa
+0x1e0: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.cpu.StrideBench::stride1@13 (line 60)
    ;   {runtime_call UncommonTrapBlob}
+0x1e4: nop  ;   {post_call_nop}
+0x1e8: movk xzr, #0x2fc
+0x1ec: movk xzr, #0x200
+0x1f0: adr x8, #+0x1a4  ;   {internal_word}
+0x1f4: str x8, [x28, #0x4c0]
+0x1f8: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1fc: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x200: movk x8, #0x1c54, lsl #16
+0x204: movk x8, #1, lsl #32
+0x208: blr x8
+0x20c: b #+0x24
+0x210: udf #1  ;   {entry_guard}
+0x214: udf #0
