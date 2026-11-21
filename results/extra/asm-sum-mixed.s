	nop
	sub	x9, sp, #20, lsl #12            // =81920
	str	xzr, [x9]
	sub	sp, sp, #48
	stp	x29, x30, [sp, #32]
	ldr	w8, #440
	ldr	w9, [x28, #32]
	cmp	x8, x9
	b.ne	#408
	ldr	w16, [x1, #12]
	sub	w10, w16, #1
	mov	x0, xzr
	cbz	w16, #308
	cmp	w10, w16
	b.hs	#324
	ldr	x12, [x1, #16]
	orr	w11, wzr, #0x1
	mov	x2, #36045                      // =0x8ccd
	movk	x2, #60757, lsl #16
	movk	x2, #45015, lsl #32
	movk	x2, #65361, lsl #48
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x12, x8
	b.lt	#24
	lsr	x13, x12, #33
	eor	x12, x13, x12
	mul	x12, x12, x2
	lsr	x13, x12, #33
	eor	x0, x13, x12
	cmp	w10, #1
	b.le	#164
	mov	w13, #2000                      // =0x7d0
	b	#124
	lsr	x15, x14, #33
	eor	x14, x15, x14
	mul	x14, x14, x2
	lsr	x15, x14, #33
	eor	x14, x15, x14
	add	x0, x14, x0
	add	w11, w11, #2
	cmp	w11, w12
	b.ge	#72
	add	x14, x1, w11, sxtw #3
	ldp	x15, x14, [x14, #16]
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x15, x8
	b.lt	#28
	lsr	x17, x15, #33
	eor	x15, x17, x15
	mul	x15, x15, x2
	lsr	x17, x15, #33
	eor	x15, x17, x15
	add	x0, x15, x0
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x14, x8
	b.ge	#-96
	b	#-76
	ldr	x12, [x28, #48]
	ldr	wzr, [x12]
	cmp	w11, w10
	b.ge	#36
	sub	w12, w16, w11
	cmp	w10, w11
	sub	w14, w12, #1
	csel	w14, wzr, w14, lt
	cmp	w14, #2000
	csel	w12, w13, w14, hi
	add	w12, w12, w11
	b	#-112
	cmp	w11, w16
	b.ge	#64
	add	x10, x1, w11, sxtw #3
	ldr	x10, [x10, #16]
	mov	x8, #1000                       // =0x3e8
	movk	x8, #8, lsl #16
	cmp	x10, x8
	b.lt	#28
	lsr	x12, x10, #33
	eor	x10, x12, x10
	mul	x10, x10, x2
	lsr	x12, x10, #33
	eor	x10, x12, x10
	add	x0, x10, x0
	add	w11, w11, #1
	cmp	w11, w16
	b.lt	#-56
	ldp	x29, x30, [sp, #32]
	add	sp, sp, #48
	ldr	x8, [x28, #40]
	cmp	sp, x8
	b.hi	#56
	ret
