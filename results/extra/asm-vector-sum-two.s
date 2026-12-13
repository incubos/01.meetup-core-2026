+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x50
+0x10: stp x29, x30, [sp, #0x40]
+0x14: ldr w8, #+0x238
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x224
+0x24: ldr w29, [x1, #0x10]
+0x28: add x10, x27, x29, lsl #3
+0x2c: ldr w16, [x10, #0xc]  ; implicit exception: dispatches to +0x204
+0x30: movi v16.2d, #0000000000000000
+0x34: cbz w16, #+0x1c4
+0x38: sxtw x11, w16
+0x3c: add x12, x11, #3
+0x40: and x12, x12, #0xfffffffffffffffc
+0x44: sxtw x12, w12
+0x48: sub w13, w16, #1
+0x4c: sub x14, x12, #2
+0x50: sub x12, x12, #4
+0x54: sub x11, x11, #1
+0x58: tbnz w13, #0x1f, #+0x1cc
+0x5c: cmp w16, #1
+0x60: b.eq #+0x1cc
+0x64: cmp x12, x11
+0x68: b.hs #+0x1cc
+0x6c: cmp w13, #2
+0x70: b.ls #+0x1cc
+0x74: cmp x14, x11
+0x78: b.hs #+0x1cc
+0x7c: ldr q17, [x10, #0x20]
+0x80: ldr q18, [x10, #0x10]
+0x84: sub w12, w16, #0x1c
+0x88: mov w8, #0x7ffffffc
+0x8c: cmp w16, w8
+0x90: b.gt #+0x1e8
+0x94: add v18.2d, v16.2d, v18.2d
+0x98: add v16.2d, v16.2d, v17.2d
+0x9c: mov w13, #4
+0xa0: cmp w12, #4
+0xa4: b.le #+0x170
+0xa8: mov w14, #0x7d00
+0xac: sub w11, w16, w13
+0xb0: sub w11, w11, #0x1c
+0xb4: cmp w12, w13
+0xb8: csel w11, wzr, w11, lt
+0xbc: mov w8, #0x7d00
+0xc0: cmp w11, w8
+0xc4: csel w11, w14, w11, hi
+0xc8: add w15, w11, w13
+0xcc: nop 
+0xd0: add x11, x10, w13, sxtw #3
+0xd4: ldr q17, [x11, #0x20]
+0xd8: ldr q19, [x11, #0x10]
+0xdc: ldr q20, [x11, #0x40]
+0xe0: add v18.2d, v19.2d, v18.2d
+0xe4: add v16.2d, v17.2d, v16.2d
+0xe8: ldr q17, [x11, #0x30]
+0xec: ldr q19, [x11, #0x60]
+0xf0: add v17.2d, v18.2d, v17.2d
+0xf4: ldr q18, [x11, #0x50]
+0xf8: add v16.2d, v20.2d, v16.2d
+0xfc: ldr q20, [x11, #0x70]
+0x100: add v16.2d, v19.2d, v16.2d
+0x104: add v17.2d, v18.2d, v17.2d
+0x108: ldr q18, [x11, #0x80]
+0x10c: ldr q19, [x11, #0xa0]
+0x110: add v16.2d, v16.2d, v18.2d
+0x114: ldr q18, [x11, #0x90]
+0x118: add v17.2d, v20.2d, v17.2d
+0x11c: ldr q20, [x11, #0xc0]
+0x120: add v17.2d, v18.2d, v17.2d
+0x124: ldr q18, [x11, #0xb0]
+0x128: add v16.2d, v19.2d, v16.2d
+0x12c: ldr q19, [x11, #0xe0]
+0x130: add v16.2d, v20.2d, v16.2d
+0x134: add v17.2d, v18.2d, v17.2d
+0x138: ldr q18, [x11, #0xd0]
+0x13c: ldr q20, [x11, #0x100]
+0x140: add v17.2d, v18.2d, v17.2d
+0x144: ldr q18, [x11, #0xf0]
+0x148: add v16.2d, v19.2d, v16.2d
+0x14c: add v18.2d, v18.2d, v17.2d
+0x150: add v16.2d, v20.2d, v16.2d
+0x154: add w13, w13, #0x20
+0x158: cmp w13, w15
+0x15c: b.lt #+0xd0
+0x160: ldr x11, [x28, #0x30]  ; ImmutableOopMap {r10=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.VectorSumBench::twoVectorSums@62 (line 101)
+0x164: ldr wzr, [x11]  ;   {poll}
+0x168: cmp w13, w12
+0x16c: b.lt #+0xac
+0x170: cmp w13, w16
+0x174: b.ge #+0x198
+0x178: add x11, x10, w13, sxtw #3
+0x17c: ldr q17, [x11, #0x20]
+0x180: ldr q19, [x11, #0x10]
+0x184: add v16.2d, v17.2d, v16.2d
+0x188: add v18.2d, v19.2d, v18.2d
+0x18c: add w13, w13, #4
+0x190: cmp w13, w16
+0x194: b.lt #+0x178
+0x198: add v16.2d, v16.2d, v18.2d
+0x19c: mov x10, xzr
+0x1a0: addp d17, v16.2d
+0x1a4: mov x0, v17.d[0]
+0x1a8: add x0, x0, x10
+0x1ac: ldp x29, x30, [sp, #0x40]
+0x1b0: add sp, sp, #0x50
+0x1b4: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x1b8: cmp sp, x8
+0x1bc: b.hi #+0x218
+0x1c0: ret 
+0x1c4: mov v18.16b, v16.16b
+0x1c8: b #+0x198
+0x1cc: mov w1, #-0x92
+0x1d0: str w16, [sp]
+0x1d4: str q16, [sp, #0x20]
+0x1d8: bl #<outside>  ; ImmutableOopMap {rfp=NarrowOop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.VectorSumBench::twoVectorSums@26 (line 101)
    ;   {runtime_call UncommonTrapBlob}
+0x1dc: nop  ;   {post_call_nop}
+0x1e0: movk xzr, #0x2f4
+0x1e4: movk xzr, #0x100
+0x1e8: mov w1, #-0x9a
+0x1ec: str w16, [sp]
+0x1f0: str q16, [sp, #0x20]
+0x1f4: bl #<outside>  ; ImmutableOopMap {rfp=NarrowOop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.VectorSumBench::twoVectorSums@26 (line 101)
    ;   {runtime_call UncommonTrapBlob}
+0x1f8: nop  ;   {post_call_nop}
+0x1fc: movk xzr, #0x310
+0x200: movk xzr, #0x200
+0x204: mov w1, #-0xa
+0x208: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.cpu.VectorSumBench::twoVectorSums@25 (line 101)
    ;   {runtime_call UncommonTrapBlob}
+0x20c: nop  ;   {post_call_nop}
+0x210: movk xzr, #0x324
+0x214: movk xzr, #0x300
+0x218: adr x8, #+0x1b4  ;   {internal_word}
+0x21c: str x8, [x28, #0x4c0]
+0x220: b #<outside>  ;   {runtime_call SafepointBlob}
+0x224: mov x8, #0x180  ;   {runtime_call Stub::method_entry_barrier}
+0x228: movk x8, #0x28b8, lsl #16
+0x22c: movk x8, #1, lsl #32
+0x230: blr x8
+0x234: b #+0x24
+0x238: udf #1  ;   {entry_guard}
+0x23c: udf #0
