+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x40
+0x10: stp x29, x30, [sp, #0x30]
+0x14: ldr w8, #+0x204
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1f0
+0x24: ldr w29, [x1, #0x10]
+0x28: add x10, x27, x29, lsl #3
+0x2c: ldr w17, [x10, #0xc]  ; implicit exception: dispatches to +0x1d0
+0x30: movi v16.2d, #0000000000000000
+0x34: cbz w17, #+0x170
+0x38: sxtw x11, w17
+0x3c: add x12, x11, #1
+0x40: and x12, x12, #0xfffffffffffffffe
+0x44: sub x11, x11, #1
+0x48: mov x13, #-2
+0x4c: add x12, x13, w12, sxtw
+0x50: sub w13, w17, #1
+0x54: tbnz w13, #0x1f, #+0x198
+0x58: cmp w17, #1
+0x5c: b.eq #+0x198
+0x60: cmp x12, x11
+0x64: b.hs #+0x198
+0x68: ldr q17, [x10, #0x10]
+0x6c: sub w12, w17, #0x1e
+0x70: mov w8, #0x7ffffffe
+0x74: cmp w17, w8
+0x78: b.gt #+0x1b4
+0x7c: add v16.2d, v16.2d, v17.2d
+0x80: mov w13, #2
+0x84: cmp w12, #2
+0x88: b.le #+0x150
+0x8c: mov w14, #0x7d00
+0x90: sub w11, w17, w13
+0x94: sub w15, w11, #0x1e
+0x98: cmp w12, w13
+0x9c: csel w15, wzr, w15, lt
+0xa0: mov w8, #0x7d00
+0xa4: cmp w15, w8
+0xa8: csel w11, w14, w15, hi
+0xac: add w15, w11, w13
+0xb0: add x11, x10, w13, sxtw #3
+0xb4: ldr q17, [x11, #0x10]
+0xb8: ldr q18, [x11, #0x20]
+0xbc: add v16.2d, v17.2d, v16.2d
+0xc0: ldr q17, [x11, #0x30]
+0xc4: add v16.2d, v18.2d, v16.2d
+0xc8: ldr q18, [x11, #0x40]
+0xcc: add v16.2d, v17.2d, v16.2d
+0xd0: ldr q17, [x11, #0x50]
+0xd4: add v16.2d, v16.2d, v18.2d
+0xd8: ldr q18, [x11, #0x60]
+0xdc: add v16.2d, v17.2d, v16.2d
+0xe0: ldr q17, [x11, #0x70]
+0xe4: add v16.2d, v18.2d, v16.2d
+0xe8: ldr q18, [x11, #0x80]
+0xec: add v16.2d, v17.2d, v16.2d
+0xf0: ldr q17, [x11, #0x90]
+0xf4: add v16.2d, v16.2d, v18.2d
+0xf8: ldr q18, [x11, #0xa0]
+0xfc: add v16.2d, v17.2d, v16.2d
+0x100: ldr q17, [x11, #0xb0]
+0x104: add v16.2d, v18.2d, v16.2d
+0x108: ldr q18, [x11, #0xc0]
+0x10c: add v16.2d, v17.2d, v16.2d
+0x110: ldr q17, [x11, #0xd0]
+0x114: add v16.2d, v16.2d, v18.2d
+0x118: ldr q18, [x11, #0xe0]
+0x11c: add v16.2d, v17.2d, v16.2d
+0x120: ldr q17, [x11, #0xf0]
+0x124: add v16.2d, v18.2d, v16.2d
+0x128: ldr q18, [x11, #0x100]
+0x12c: add v16.2d, v17.2d, v16.2d
+0x130: add v16.2d, v18.2d, v16.2d
+0x134: add w13, w13, #0x20
+0x138: cmp w13, w15
+0x13c: b.lt #+0xb0
+0x140: ldr x11, [x28, #0x30]  ; ImmutableOopMap {r10=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.VectorSumBench::oneVectorSum@36 (line 86)
+0x144: ldr wzr, [x11]  ;   {poll}
+0x148: cmp w13, w12
+0x14c: b.lt #+0x90
+0x150: cmp w13, w17
+0x154: b.ge #+0x170
+0x158: add x11, x10, w13, sxtw #3
+0x15c: ldr q17, [x11, #0x10]
+0x160: add v16.2d, v17.2d, v16.2d
+0x164: add w13, w13, #2
+0x168: cmp w13, w17
+0x16c: b.lt #+0x158
+0x170: mov x10, xzr
+0x174: addp d17, v16.2d
+0x178: mov x0, v17.d[0]
+0x17c: add x0, x0, x10
+0x180: ldp x29, x30, [sp, #0x30]
+0x184: add sp, sp, #0x40
+0x188: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x18c: cmp sp, x8
+0x190: b.hi #+0x1e4
+0x194: ret 
+0x198: mov w1, #-0x92
+0x19c: str w17, [sp]
+0x1a0: str q16, [sp, #0x10]
+0x1a4: bl #<outside>  ; ImmutableOopMap {rfp=NarrowOop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.VectorSumBench::oneVectorSum@17 (line 86)
    ;   {runtime_call UncommonTrapBlob}
+0x1a8: nop  ;   {post_call_nop}
+0x1ac: movk xzr, #0x2c0
+0x1b0: movk xzr, #0x100
+0x1b4: mov w1, #-0x9a
+0x1b8: str w17, [sp]
+0x1bc: str q16, [sp, #0x10]
+0x1c0: bl #<outside>  ; ImmutableOopMap {rfp=NarrowOop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.VectorSumBench::oneVectorSum@17 (line 86)
    ;   {runtime_call UncommonTrapBlob}
+0x1c4: nop  ;   {post_call_nop}
+0x1c8: movk xzr, #0x2dc
+0x1cc: movk xzr, #0x200
+0x1d0: mov w1, #-0xa
+0x1d4: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.cpu.VectorSumBench::oneVectorSum@16 (line 86)
    ;   {runtime_call UncommonTrapBlob}
+0x1d8: nop  ;   {post_call_nop}
+0x1dc: movk xzr, #0x2f0
+0x1e0: movk xzr, #0x300
+0x1e4: adr x8, #+0x188  ;   {internal_word}
+0x1e8: str x8, [x28, #0x4c0]
+0x1ec: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1f0: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x1f4: movk x8, #0x1d54, lsl #16
+0x1f8: movk x8, #1, lsl #32
+0x1fc: blr x8
+0x200: b #+0x24
+0x204: udf #1  ;   {entry_guard}
